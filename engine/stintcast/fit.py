"""Learn every simulator parameter from race history, time-honestly.

`facts(race)` extracts what one race teaches (pit losses, neutralisations, retirements, tyre wear,
pit behaviour, overtakes). `Knowledge.from_history(facts_before_target)` pools only races held
before the race being predicted, shrinking circuit and team estimates toward global ones when
history is thin. `estimate(race, lap, knowledge)` turns a race in progress into a simulator
state plus parameters, including a Bayesian estimate of each driver's true pace.
"""

from __future__ import annotations

import itertools
from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from scipy.optimize import minimize

from .data import Race
from .sim import COMPOUNDS, DRY, GREEN, SC, VSC, Params, RaceState

CIDX = {c: i for i, c in enumerate(COMPOUNDS)}


# ---------------------------------------------------------------- per-race facts


def _cum_times(race: Race) -> pd.DataFrame:
    """Lap x driver cumulative race time (seconds)."""
    lt = race.laps.pivot_table(index="lap", columns="driver", values="lap_time", aggfunc="first").sort_index()
    return lt.cumsum()


def _neutral_periods(track: pd.Series) -> list[tuple[str, int]]:
    """(kind, length in laps) for each SC / VSC / red period."""
    out, prev, run = [], "green", 0
    for s in list(track) + ["green"]:
        if s == prev and s != "green":
            run += 1
        else:
            if prev != "green":
                out.append((prev, run))
            prev, run = s, 1
    return out


MIN_COMPOUND_LAPS = 40
MIN_AGE_RANGE = 8


def _deg_fit(laps: pd.DataFrame) -> dict | None:
    """lap_time ~ driver + compound offset + compound-specific wear x age + fuel x lap, on clean dry laps.

    A compound is only estimated when it has enough laps over a real range of tyre ages; a small ridge
    penalty keeps near-collinear races (one compound, one stint length) from producing absurd values,
    and fits outside physical bounds are dropped rather than clipped.
    """
    df = laps[laps["clean"] & laps["compound"].isin(COMPOUNDS[:DRY]) & laps["tyre_age"].notna()]
    support = df.groupby("compound")["tyre_age"].agg(["size", lambda a: a.max() - a.min()])
    support.columns = ["n", "span"]
    comps = [c for c in COMPOUNDS[:DRY] if c in support.index and support.loc[c, "n"] >= MIN_COMPOUND_LAPS and support.loc[c, "span"] >= MIN_AGE_RANGE]
    df = df[df["compound"].isin(comps)]
    if len(df) < 200 or len(comps) < 2:
        return None
    drivers = sorted(df["driver"].unique())
    X = [pd.get_dummies(df["driver"]).reindex(columns=drivers, fill_value=0).to_numpy(float)]
    for c in comps[1:]:
        X.append((df["compound"] == c).to_numpy(float)[:, None])
    for c in comps:
        X.append(((df["compound"] == c) * df["tyre_age"]).to_numpy(float)[:, None])
    X.append(df["lap"].to_numpy(float)[:, None])
    X = np.hstack(X)
    y = df["lap_time"].to_numpy(float)
    k = len(drivers)
    ridge = np.full(X.shape[1], 1.0)
    ridge[:k] = 1e-3  # driver levels are free; tyre and fuel terms are shrunk slightly toward 0
    beta = np.linalg.solve(X.T @ X + np.diag(ridge), X.T @ y)
    resid = y - X @ beta
    off = {comps[0]: 0.0} | {c: float(beta[k + i]) for i, c in enumerate(comps[1:])}
    j = k + len(comps) - 1
    deg = {c: float(beta[j + i]) for i, c in enumerate(comps)}
    fuel = float(beta[-1])
    base = off.get("SOFT", 0.0)
    off = {c: v - base for c, v in off.items()}
    if any(not -0.05 <= v <= 0.3 for v in deg.values()) or any(abs(v) > 2.5 for v in off.values()) or not -0.2 <= fuel <= 0.05:
        return None  # physically implausible: this race can't separate tyre wear from everything else
    return {"deg": deg, "offset": off, "fuel": fuel, "sd": float(resid.std()), "n": len(df)}


def _pit_rows(race: Race) -> pd.DataFrame:
    """Lap-level rows for the rival pit model (dry, compound known)."""
    df = race.laps[race.laps["compound"].isin(COMPOUNDS[:DRY]) & race.laps["tyre_age"].notna()].copy()
    if df.empty:
        return df
    df = df.sort_values(["driver", "lap"])
    used = df.groupby("driver")["compound"].transform(lambda s: s.ne(s.iloc[0]).cummax())  # second compound used yet?
    df["needs_rule"] = ~used
    df["laps_left"] = race.total_laps - df["lap"]
    df["neutral"] = df["neutralised"]
    return df[["compound", "tyre_age", "needs_rule", "laps_left", "neutral", "pit_in", "lap"]]


def _overtake_rows(race: Race) -> list[tuple[float, int]]:
    """(pace advantage of the car behind, passed next lap?) for close green-flag pairs."""
    cum = _cum_times(race)
    clean = race.laps[race.laps["clean"]].groupby("driver")["lap_time"].median()
    pits = set(zip(race.pits["driver"], race.pits["lap"], strict=False))
    rows = []
    laps = list(cum.index)
    for a, b in itertools.pairwise(laps):
        if race.track.get(b, "green") != "green" or race.track.get(a, "green") != "green":
            continue
        t, t2 = cum.loc[a].dropna().sort_values(), cum.loc[b]
        names = list(t.index)
        for front, back in itertools.pairwise(names):
            gap = t[back] - t[front]
            if not (0 < gap < 1.0) or front not in clean or back not in clean:
                continue
            if any((x, lap) in pits for x in (front, back) for lap in (a, b)) or pd.isna(t2.get(front)) or pd.isna(t2.get(back)):
                continue
            rows.append((float(clean[front] - clean[back]), int(t2[back] < t2[front])))
    return rows


def rel_pace(laps: pd.DataFrame) -> dict[str, tuple[float, int]]:
    """Driver -> (median lap time vs the field on the same lap, laps used): free-air, representative laps only."""
    usable = laps[laps["free_air"] if "free_air" in laps else laps["clean"]].dropna(subset=["lap_time"])
    if usable.empty:
        return {}
    field = laps.dropna(subset=["lap_time"]).groupby("lap")["lap_time"].median()
    usable = usable[usable["lap"].map(field) < float(field.median()) * 1.07]
    usable = usable[usable.groupby("lap")["lap_time"].transform("size") >= 3]
    rel = usable["lap_time"] - usable.groupby("lap")["lap_time"].transform("median")
    g = rel.groupby(usable["driver"])
    return {d: (float(m), int(n)) for d, m, n in zip(g.median().index, g.median(), g.size(), strict=False) if n >= 5}


def facts(race: Race) -> dict:
    laps, res = race.laps, race.results
    # pit-lane loss: in-lap + out-lap versus the driver's clean pace, green laps only
    clean_med = laps[laps["clean"]].groupby("driver")["lap_time"].median()
    lt = laps.set_index(["driver", "lap"])["lap_time"]
    losses = []
    for d, lap in zip(race.pits["driver"], race.pits["lap"], strict=False):
        if race.track.get(lap, "green") != "green" or race.track.get(lap + 1, "green") != "green" or d not in clean_med:
            continue
        t_in, t_out = lt.get((d, lap)), lt.get((d, lap + 1))
        if t_in is not None and t_out is not None and not (np.isnan(t_in) or np.isnan(t_out)):
            loss = t_in + t_out - 2 * clean_med[d]
            if 8 < loss < 45:
                losses.append(float(loss))
    periods = _neutral_periods(race.track)
    dnf = res[res["outcome"].isin(["accident", "mechanical", "other"])]
    return {
        "key": race.key,
        "date": race.date,
        "year": race.year,
        "circuit": race.circuit,
        "laps": race.total_laps,
        "driver_laps": int(res["laps_done"].sum()),
        "team_laps": res.groupby("team")["laps_done"].sum().to_dict(),
        "pit_losses": losses,
        "sc": [n for k, n in periods if k == "sc"],
        "vsc": [n for k, n in periods if k == "vsc"],
        "red": sum(1 for k, _ in periods if k == "red"),
        "crash_laps": [int(x) + 1 for x in dnf[dnf["outcome"] == "accident"]["laps_done"]],
        "mech": [(t, int(x) + 1) for t, x in zip(dnf[dnf["outcome"] == "mechanical"]["team"], dnf[dnf["outcome"] == "mechanical"]["laps_done"], strict=False)],
        "other_dnf": [(t, int(x) + 1) for t, x in zip(dnf[dnf["outcome"] == "other"]["team"], dnf[dnf["outcome"] == "other"]["laps_done"], strict=False)],
        "deg": _deg_fit(laps) if race.source == "openf1" else None,
        "stints": _stint_lengths(laps) if race.source == "openf1" else {},
        "pit_rows": _pit_rows(race) if race.source == "openf1" else None,
        "overtakes": _overtake_rows(race),
        "rain": bool(race.meta.get("rain_minutes", 0) > 5) or bool(laps["wet"].any()),
        "wet_start": bool(laps.loc[laps["lap"] <= 2, "wet"].any()),
        "rain_onset": _rain_onset(laps),
        "has_compounds": race.source == "openf1",
        "rel_pace": rel_pace(laps),
        "team_of": dict(zip(res["driver"], res["team"], strict=False)),
    }


def _rain_onset(laps: pd.DataFrame) -> int | None:
    """First lap a car switched to wet-weather tyres in a race that started dry (None if it never did)."""
    if laps.loc[laps["lap"] <= 2, "wet"].any():
        return None
    wet = laps.loc[laps["wet"], "lap"]
    return int(wet.min()) if len(wet) else None


def _stint_lengths(laps: pd.DataFrame) -> dict[str, list[int]]:
    out = defaultdict(list)
    df = laps.dropna(subset=["tyre_age"]).sort_values(["driver", "lap"])
    for _d, g in df.groupby("driver"):
        stint = (g["tyre_age"].diff().fillna(1) < 0).cumsum()
        for _s, gs in g.groupby(stint):
            if gs["pit_in"].iloc[-1] and gs["compound"].iloc[0] in COMPOUNDS[:DRY]:
                out[gs["compound"].iloc[0]].append(int(gs["tyre_age"].iloc[-1]) + 1)
    return dict(out)


# ---------------------------------------------------------------- pooled knowledge


def _shrink(local_sum: float, local_n: float, global_rate: float, strength: float) -> float:
    """Empirical-Bayes rate: local evidence pulled toward the global rate with `strength` pseudo-observations."""
    return (local_sum + strength * global_rate) / (local_n + strength)


@dataclass
class Knowledge:
    pit_loss: dict[str, float] = field(default_factory=dict)
    pit_loss_global: float = 22.0
    sc_rate: dict[str, float] = field(default_factory=dict)  # neutralisation starts per lap (all causes)
    vsc_rate: dict[str, float] = field(default_factory=dict)
    sc_global: float = 0.01
    vsc_global: float = 0.01
    sc_len: tuple[float, float] = (4.0, 1.5)
    vsc_len: tuple[float, float] = (2.0, 0.8)
    crash: dict[str, float] = field(default_factory=dict)  # per driver-lap, excluding lap 1
    crash_global: float = 0.0005
    lap1_factor: float = 10.0
    mech_team: dict[str, float] = field(default_factory=dict)
    mech_global: float = 0.0004
    deg: dict[str, dict] = field(default_factory=dict)  # circuit -> {"deg": [5], "offset": [5], "fuel": f, "sd": s}
    deg_global: dict = field(default_factory=dict)
    stint_life: dict[str, np.ndarray] = field(default_factory=dict)
    stint_life_global: np.ndarray = field(default_factory=lambda: np.array([16.0, 24.0, 32.0, 30.0, 30.0]))
    pit_logit: tuple[float, float, float, float] = (-7.0, 5.5, 2.2, 1.5)
    overtake_d0: dict[str, float] = field(default_factory=dict)
    overtake_global: float = 0.8
    overtake_scale: float = 0.35
    rain_onset: dict[str, float] = field(default_factory=dict)  # per lap: rain arriving in a race that started dry
    rain_onset_global: float = 0.001
    recent: list[dict] = field(default_factory=list)  # newest last: {"rel": {driver: (s, n)}, "team_of": {...}}
    n_races: int = 0

    @classmethod
    def from_history(cls, hist: list[dict]) -> Knowledge:
        k = cls(n_races=len(hist))
        if not hist:
            return k
        k.recent = [{"rel": f.get("rel_pace", {}), "team_of": f.get("team_of", {})} for f in sorted(hist, key=lambda f: f["date"])[-FORM_RACES:]]
        by_c = defaultdict(list)
        for f in hist:
            by_c[f["circuit"]].append(f)

        all_loss = [x for f in hist for x in f["pit_losses"]]
        k.pit_loss_global = float(np.median(all_loss)) if all_loss else 22.0
        for c, fs in by_c.items():
            ls = [x for f in fs for x in f["pit_losses"]]
            k.pit_loss[c] = (float(np.median(ls)) * len(ls) + k.pit_loss_global * 8) / (len(ls) + 8) if ls else k.pit_loss_global

        tot_laps = sum(f["laps"] for f in hist)
        k.sc_global = sum(len(f["sc"]) + f["red"] for f in hist) / tot_laps
        k.vsc_global = sum(len(f["vsc"]) for f in hist) / tot_laps
        for c, fs in by_c.items():
            laps_c = sum(f["laps"] for f in fs)
            k.sc_rate[c] = _shrink(sum(len(f["sc"]) + f["red"] for f in fs), laps_c, k.sc_global, 150)
            k.vsc_rate[c] = _shrink(sum(len(f["vsc"]) for f in fs), laps_c, k.vsc_global, 150)
        scl = [n for f in hist for n in f["sc"]]
        vscl = [n for f in hist for n in f["vsc"]]
        if len(scl) > 5:
            k.sc_len = (float(np.mean(scl)), float(np.std(scl)) + 0.5)
        if len(vscl) > 5:
            k.vsc_len = (float(np.mean(vscl)), float(np.std(vscl)) + 0.3)

        # retirements: unspecified "other" retirements are split like the specified ones
        crash_n = sum(len(f["crash_laps"]) for f in hist)
        mech_n = sum(len(f["mech"]) for f in hist)
        # recent seasons often give no cause ("Retired"): a prior split keeps both hazards alive
        share_crash = (crash_n + 0.45 * 10) / (crash_n + mech_n + 10)
        lap1 = sum(1 for f in hist for x in f["crash_laps"] if x <= 1)
        exposure = sum(f["driver_laps"] for f in hist)
        field_per_lap = exposure / max(tot_laps, 1)
        other_n = sum(len(f["other_dnf"]) for f in hist)
        other_lap1 = sum(1 for f in hist for _, x in f["other_dnf"] if x <= 1)
        lap1 += share_crash * other_lap1
        later_crashes = crash_n - sum(1 for f in hist for x in f["crash_laps"] if x <= 1) + share_crash * (other_n - other_lap1)
        k.crash_global = later_crashes / max(exposure, 1)
        k.lap1_factor = max(1.0, (lap1 / max(len(hist) * field_per_lap, 1)) / max(k.crash_global, 1e-6))
        for c, fs in by_c.items():
            cc = sum(1 for f in fs for x in f["crash_laps"] if x > 1) + share_crash * sum(len(f["other_dnf"]) for f in fs)
            k.crash[c] = _shrink(cc, sum(f["driver_laps"] for f in fs), k.crash_global, 4000)
        k.mech_global = (mech_n + (1 - share_crash) * sum(len(f["other_dnf"]) for f in hist)) / max(exposure, 1)
        # team reliability from the last ~12 months only: cars change every year
        latest = max(f["date"] for f in hist)
        recent = [f for f in hist if f["date"] >= _minus_year(latest)]
        team_fail, team_exp = defaultdict(float), defaultdict(float)
        for f in recent:
            for t, laps in f["team_laps"].items():
                team_exp[t] += laps
            for t, _ in f["mech"]:
                team_fail[t] += 1
            for t, _ in f["other_dnf"]:
                team_fail[t] += 1 - share_crash
        k.mech_team = {t: _shrink(team_fail[t], team_exp[t], k.mech_global, 3000) for t in team_exp}

        # tyres
        degs = [f["deg"] for f in hist if f["deg"]]
        k.deg_global = _pool_deg(degs, None)
        for c, fs in by_c.items():
            ds = [f["deg"] for f in fs if f["deg"]]
            k.deg[c] = _pool_deg(ds, k.deg_global) if ds else k.deg_global
        g = defaultdict(list)
        for f in hist:
            for comp, xs in f["stints"].items():
                g[comp] += xs
        glob = k.stint_life_global.copy()
        for comp, xs in g.items():
            if comp in CIDX and len(xs) > 10:
                glob[CIDX[comp]] = float(np.median(xs))
        k.stint_life_global = glob
        for c, fs in by_c.items():
            life = glob.copy()
            for comp in COMPOUNDS[:DRY]:
                xs = [x for f in fs for x in f["stints"].get(comp, [])]
                if xs:
                    life[CIDX[comp]] = (np.median(xs) * len(xs) + glob[CIDX[comp]] * 6) / (len(xs) + 6)
            k.stint_life[c] = life

        rows = [f["pit_rows"] for f in hist if f["pit_rows"] is not None and len(f["pit_rows"])]
        if rows:
            k.pit_logit = _fit_pit_logit(pd.concat(rows[-60:]), k)

        ov = [r for f in hist for r in f["overtakes"]]
        if len(ov) > 200:
            k.overtake_global, k.overtake_scale = _fit_overtake(ov)
        for c, fs in by_c.items():
            o = [r for f in fs for r in f["overtakes"]]
            if len(o) > 40:
                d0, _ = _fit_overtake(o, scale=k.overtake_scale)
                w = len(o) / (len(o) + 150)
                k.overtake_d0[c] = w * d0 + (1 - w) * k.overtake_global

        dry_starts = [f for f in hist if f["has_compounds"] and not f.get("wet_start")]
        exposure = sum((f["rain_onset"] or f["laps"]) for f in dry_starts)
        k.rain_onset_global = (sum(f["rain_onset"] is not None for f in dry_starts) + 0.5) / (exposure + 500)
        for c, fs in by_c.items():
            ds = [f for f in fs if f["has_compounds"] and not f.get("wet_start")]
            k.rain_onset[c] = _shrink(sum(f["rain_onset"] is not None for f in ds), sum((f["rain_onset"] or f["laps"]) for f in ds), k.rain_onset_global, 600)
        return k


    def form(self, drivers: list[str], teams: list[str]) -> tuple[np.ndarray, np.ndarray]:
        """Recent pace vs the field (s/lap, negative = faster) and its weight of evidence, per driver.

        Newer races count more (half-life FORM_HALF_LIFE races). A driver with little or no data is pulled
        toward the team's form, then toward the back of the field for an unknown team.
        """
        D = len(drivers)
        mu, w = np.zeros(D), np.zeros(D)
        team_sum, team_w = defaultdict(float), defaultdict(float)
        for age, r in enumerate(reversed(self.recent)):
            decay = 0.5 ** (age / FORM_HALF_LIFE)
            for d, (x, n) in r["rel"].items():
                t = r["team_of"].get(d)
                if t:
                    team_sum[t] += decay * x
                    team_w[t] += decay
        for i, (d, t) in enumerate(zip(drivers, teams, strict=False)):
            s = ws = 0.0
            for age, r in enumerate(reversed(self.recent)):
                if d in r["rel"]:
                    decay = 0.5 ** (age / FORM_HALF_LIFE)
                    s += decay * r["rel"][d][0]
                    ws += decay
            team = team_sum[t] / team_w[t] if team_w.get(t) else 0.5  # unknown team: assume off the pace
            mu[i] = (s + FORM_TEAM_PULL * team) / (ws + FORM_TEAM_PULL)
            w[i] = ws
        return mu - np.median(mu), w


def _minus_year(date: str) -> str:
    return f"{int(date[:4]) - 1}{date[4:]}"


def _pool_deg(fits: list[dict], prior: dict | None) -> dict:
    deg, off = np.array([0.09, 0.06, 0.04, 0.08, 0.05]), np.array([0.0, 0.35, 0.7, 0.0, 0.0])
    fuel, sd = -0.055, 0.6
    if prior:
        deg, off, fuel, sd = prior["deg"].copy(), prior["offset"].copy(), prior["fuel"], prior["sd"]
    if not fits:
        return {"deg": deg, "offset": off, "fuel": fuel, "sd": sd}
    w0 = 2.0 if prior else 0.0
    for comp in COMPOUNDS[:DRY]:
        i = CIDX[comp]
        xs = [f["deg"][comp] for f in fits if comp in f["deg"]]
        os_ = [f["offset"][comp] for f in fits if comp in f["offset"]]
        if xs:
            deg[i] = (np.median(np.clip(xs, -0.05, 0.4)) * len(xs) + w0 * deg[i]) / (len(xs) + w0)
        if os_ and comp != "SOFT":
            off[i] = (np.median(np.clip(os_, -1.5, 3.0)) * len(os_) + w0 * off[i]) / (len(os_) + w0)
    # tyre physics: fresh softs are fastest and wear fastest, hards the opposite
    off[1] = max(off[1], 0.1)
    off[2] = max(off[2], off[1] + 0.1)
    deg[0] = max(deg[0], deg[1] + 0.01)
    deg[2] = min(deg[2], deg[1] - 0.005)
    deg[:3] = np.clip(deg[:3], 0.005, 0.3)
    fuels = [f["fuel"] for f in fits]
    fuel = (np.median(np.clip(fuels, -0.2, 0.05)) * len(fuels) + w0 * fuel) / (len(fuels) + w0)
    sd = float(np.median([f["sd"] for f in fits]))
    return {"deg": deg, "offset": off, "fuel": float(fuel), "sd": sd}


def _pit_features(df: pd.DataFrame, life: np.ndarray) -> np.ndarray:
    ci = df["compound"].map(CIDX).to_numpy()
    ratio = df["tyre_age"].to_numpy(float) / life[ci]
    urg = df["needs_rule"].to_numpy(float) * np.clip(1 - df["laps_left"].to_numpy(float) / 12.0, 0, 1) * 6.0
    return np.column_stack([np.ones(len(df)), ratio, df["neutral"].to_numpy(float), urg])


def _fit_pit_logit(df: pd.DataFrame, k: Knowledge) -> tuple[float, float, float, float]:
    df = df[df["laps_left"] > 0]
    X = _pit_features(df, k.stint_life_global)
    y = df["pit_in"].to_numpy(float)

    def nll(b):
        z = X @ b
        return float(np.sum(np.logaddexp(0, z) - y * z) + 0.01 * b @ b)

    r = minimize(nll, np.array(k.pit_logit), method="L-BFGS-B")
    return tuple(float(x) for x in r.x)


def _fit_overtake(rows: list[tuple[float, int]], scale: float | None = None) -> tuple[float, float]:
    a = np.array(rows, float)
    adv, y = a[:, 0], a[:, 1]

    def nll(t):
        d0, s = t[0], scale if scale is not None else np.exp(t[1])
        z = (adv - d0) / s
        return float(np.sum(np.logaddexp(0, z) - y * z))

    if scale is None:
        r = minimize(nll, np.array([0.8, np.log(0.35)]), method="Nelder-Mead")
        return float(r.x[0]), float(np.exp(r.x[1]))
    r = minimize(nll, np.array([0.8]), method="Nelder-Mead")
    return float(r.x[0]), scale


# ---------------------------------------------------------------- race in progress -> simulator inputs


PRIOR_SD = 0.25  # s/lap spread of true pace around the grid prior (tuned on 2023-24, validated on 2025-26: tune.py)
FORM_RACES = 6  # races of recent form kept
FORM_HALF_LIFE = 2.0  # races: weight halves every two races back
FORM_TEAM_PULL = 1.0  # pseudo-races of team-mate form mixed into each driver's own
FORM_SD = 0.20  # s/lap: this weekend vs recent form (tuned on 2023-24; held-out 2025-26 early-race Brier -3.9% vs grid only)
GRID_SD = 0.30  # s/lap: how noisily the grid reflects true race pace
GRID_STEP = 0.12  # s/lap per grid slot in the prior (tuned, see tune.py)
VAR_POOL = 10  # pseudo-laps of the historical lap-time scatter mixed into each driver's own


def estimate(race: Race, lap: int, k: Knowledge, raining: bool | None = None) -> tuple[RaceState, Params]:
    """State after `lap` completed laps, plus parameters for the rest of the race."""
    res = race.results.set_index("driver")
    drivers = list(res.index)
    D = len(drivers)
    laps = race.laps[race.laps["lap"] <= lap]
    deg = k.deg.get(race.circuit, k.deg_global) or _pool_deg([], None)

    # positions and gaps
    cum = laps.groupby("driver")["lap_time"].sum()
    done = laps.groupby("driver")["lap"].max()
    alive = np.array([(lap == 0) or (done.get(d, 0) >= lap) or _still_running(res.loc[d], lap) for d in drivers])
    if lap == 0:
        grid = res["grid"].fillna(D).to_numpy(float)
        gap = (grid - grid.min()) * 0.25
    elif "end" in laps and laps["end"].notna().any():
        # timing-line crossings: robust to missing lap durations (pit laps often lack one)
        ends = laps.pivot_table(index="lap", columns="driver", values="end", aggfunc="first")
        typical = float(np.nanmedian(race.laps["lap_time"]))
        gap = []
        for d in drivers:
            if d not in ends or ends[d].dropna().empty:
                gap.append(np.nan)
                continue
            m = int(ends[d].dropna().index.max())
            gap.append(ends.loc[m, d] - ends.loc[m].min() + (lap - m) * typical)
        gap = np.array(gap, float)
    else:
        lead = cum[done >= lap].min() if (done >= lap).any() else cum.min()
        gap = np.array([cum.get(d, np.nan) - lead + max(0, lap - done.get(d, lap)) * 95.0 for d in drivers])
    gap = np.where(alive, np.nan_to_num(gap, nan=999.0), 999.0)  # retired / no time yet: out of the running order

    # tyres
    last = laps.sort_values("lap").groupby("driver").tail(1).set_index("driver")
    if lap == 0 or "compound" not in last or last["compound"].isna().all():
        start = race.laps[race.laps["lap"] == 1].set_index("driver")
        compound = np.array([CIDX.get(str(start["compound"].get(d)) if "compound" in start else "MEDIUM", 1) for d in drivers])
        age = np.zeros(D)
    else:
        compound = np.array([CIDX.get(str(last["compound"].get(d)), 1) for d in drivers])
        age = np.array([last["tyre_age"].get(d, 0) if pd.notna(last["tyre_age"].get(d, np.nan)) else 0 for d in drivers], float)
    used = np.zeros((D, len(COMPOUNDS)), bool)
    for i, d in enumerate(drivers):
        cs = laps[(laps["driver"] == d)]["compound"].dropna()
        for c in set(cs) | {COMPOUNDS[compound[i]]}:
            if c in CIDX:
                used[i, CIDX[c]] = True
    stops = np.array([int(((race.pits["driver"] == d) & (race.pits["lap"] <= lap)).sum()) for d in drivers])

    # pace: Bayesian update of a grid-based prior, from free-air laps measured against the field on the
    # same lap (cancels fuel, track evolution and any lap where everyone was slowed)
    grid = res["grid"].fillna(D).to_numpy(float)
    grid_prior = (grid - np.median(grid)) * GRID_STEP
    if k.recent:
        # recent form and the grid are two noisy views of this weekend's pace: precision-weighted
        form_mu, form_w = k.form(drivers, list(res["team"]))
        f_var = FORM_SD**2 + 0.25 / (form_w + 0.5)  # little recent evidence -> wider
        prior_var = 1 / (1 / f_var + 1 / GRID_SD**2)
        prior = prior_var * (form_mu / f_var + grid_prior / GRID_SD**2)
    else:
        prior, prior_var = grid_prior, np.full(D, PRIOR_SD**2)
    noise = np.full(D, max(deg["sd"], 0.5))
    post_mu, post_sd = prior.copy(), np.sqrt(prior_var)
    usable = laps[laps["free_air"] if "free_air" in laps else laps["clean"]].copy()
    if len(usable):
        field = laps.dropna(subset=["lap_time"]).groupby("lap")["lap_time"].median()
        green_norm = float(field.median())
        usable = usable[usable["lap"].map(field) < green_norm * 1.07]  # whole field slowed: not a pace lap
        usable = usable[usable.groupby("lap")["lap_time"].transform("size") >= 3]  # need a field to compare with
    base_now = float(np.nanmedian(race.laps["lap_time"]))
    if len(usable) >= 4:
        ci = usable["compound"].map(CIDX).fillna(1).astype(int).to_numpy()
        adj = usable["lap_time"].to_numpy() - deg["offset"][ci] - deg["deg"][ci] * usable["tyre_age"].fillna(5).to_numpy()
        usable = usable.assign(adj=adj)
        usable["rel"] = usable["adj"] - usable.groupby("lap")["adj"].transform("median")
        recent = usable[usable["lap"] > lap - 6]
        base_now = float(np.median((recent if len(recent) >= 3 else usable)["adj"])) + deg["fuel"] * 0.5
        pooled_var = max(deg["sd"], 0.5) ** 2
        for i, d in enumerate(drivers):
            x = usable.loc[usable["driver"] == d, "rel"].to_numpy()
            if len(x) >= 2:
                # robust centre and spread; spread pooled toward the historical norm until there are enough laps
                centre = float(np.median(x))
                mad_var = (1.4826 * float(np.median(np.abs(x - centre)))) ** 2
                s2 = (len(x) * mad_var + VAR_POOL * pooled_var) / (len(x) + VAR_POOL)
                noise[i] = np.sqrt(s2)
                prec = 1 / prior_var[i] + len(x) / s2
                post_mu[i] = (prior[i] / prior_var[i] + len(x) * centre / s2) / prec
                post_sd[i] = np.sqrt(1 / prec)
    pace = base_now + post_mu

    track_now = race.track.get(lap, "green") if lap > 0 else "green"
    tcode = {"green": GREEN, "sc": SC, "vsc": VSC, "red": SC}[track_now]
    elapsed = 0
    while tcode != GREEN and race.track.get(lap - elapsed, "green") == track_now:
        elapsed += 1
    mean_len = k.sc_len[0] if tcode == SC else k.vsc_len[0]
    state = RaceState(
        drivers=drivers,
        lap=lap,
        total_laps=race.total_laps,
        gap=gap,
        compound=compound,
        tyre_age=age,
        stops=stops,
        used=used,
        alive=alive,
        track=tcode,
        track_laps_left=int(max(1, round(mean_len - elapsed))) if tcode != GREEN else 0,
        raining=bool(raining) if raining is not None else bool(lap > 0 and laps[laps["lap"] == lap]["wet"].any()),
    )
    params = circuit_params(race.circuit, list(res["team"]), k, pace, post_sd, noise)
    return state, params


def circuit_params(circuit: str, teams: list[str], k: Knowledge, pace, pace_sd, noise) -> Params:
    """Everything the simulator needs about this circuit and these teams, plus the given pace estimates."""
    deg = k.deg.get(circuit, k.deg_global) or _pool_deg([], None)
    crash = k.crash.get(circuit, k.crash_global)
    sc_rate, vsc_rate = k.sc_rate.get(circuit, k.sc_global), k.vsc_rate.get(circuit, k.vsc_global)
    field_crash = crash * len(teams)
    return Params(
        pace=np.asarray(pace, float),
        pace_sd=np.asarray(pace_sd, float),
        noise_sd=np.asarray(noise, float),
        deg=deg["deg"],
        compound_offset=deg["offset"],
        fuel_per_lap=deg["fuel"],
        pit_loss=k.pit_loss.get(circuit, k.pit_loss_global),
        sc_laps=k.sc_len,
        vsc_laps=k.vsc_len,
        background_sc=max(1e-4, sc_rate - field_crash * 0.55),
        background_vsc=max(1e-4, vsc_rate - field_crash * 0.3),
        crash_hazard=crash,
        lap1_crash_factor=k.lap1_factor,
        mech_hazard=np.array([k.mech_team.get(t, k.mech_global) for t in teams]),
        rain_hazard=k.rain_onset.get(circuit, k.rain_onset_global),
        stint_life=k.stint_life.get(circuit, k.stint_life_global),
        pit_logit=k.pit_logit,
        overtake_d0=k.overtake_d0.get(circuit, k.overtake_global),
        overtake_scale=k.overtake_scale,
    )


def _still_running(row: pd.Series, lap: int) -> bool:
    """Classified (even if lapped) and not retired before this lap."""
    return row["outcome"] in ("finished", "lapped") or row["laps_done"] >= lap

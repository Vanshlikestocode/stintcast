"""Forecast a race before it starts.

Before qualifying: each simulated weekend draws every driver's true pace from recent form (with
uncertainty), simulates qualifying from it, then plays the race out at this circuit with its learned
safety-car, crash, failure, pit-loss, tyre and overtaking rates. After qualifying, pass the real grid.

  python -m stintcast.forecast upcoming --entry 2026-22 --circuit yas_marina --laps 58 \
      --date 2026-12-06 --name "Abu Dhabi Grand Prix" [--grid grid.json]
  python -m stintcast.forecast backtest      # every 2024-26 race from form alone, scored
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from . import fit
from .backtest import EVENTS, OUT, load_facts, score
from .data import Race, all_races
from .fit import CIDX, Knowledge, circuit_params
from .sim import COMPOUNDS, RaceState, simulate

WEB = Path(__file__).resolve().parents[2] / "web" / "public"
GRID_GAP = 0.25  # seconds between grid slots at the start


def base_lap(races: list[Race], circuit: str, before: str) -> float:
    """Typical green lap time at this circuit from the latest earlier race there (sets SC lap times etc.)."""
    there = [r for r in races if r.circuit == circuit and r.date < before]
    src = max(there, key=lambda r: r.date) if there else None
    laps = src.laps if src is not None else pd.concat([r.laps for r in races[-5:]])
    return float(laps.loc[laps["clean"], "lap_time"].median())


def forecast(drivers: list[str], teams: list[str], circuit: str, total_laps: int, k: Knowledge, base: float,
             n: int = 10_000, grid: list[int] | None = None, n_weekends: int = 40, seed: int = 1) -> dict:
    """Win / podium / points chances and expected grid for a race not yet started."""
    rng = np.random.default_rng(seed)
    D = len(drivers)
    mu, w = k.form(drivers, teams)
    f_var = fit.FORM_SD**2 + 0.25 / (w + 0.5)
    if grid is not None:
        # the real grid is evidence about this weekend's pace: precision-weighted with recent form
        g = np.asarray(grid, float)
        grid_prior = (g - np.median(g)) * fit.GRID_STEP
        post_var = 1 / (1 / f_var + 1 / fit.GRID_SD**2)
        mu, f_var = post_var * (mu / f_var + grid_prior / fit.GRID_SD**2), post_var
    f_sd = np.sqrt(f_var)
    noise = np.full(D, max((k.deg.get(circuit, k.deg_global) or {}).get("sd", 0.6), 0.5))
    finish = np.zeros((D, D))
    grid_sum = np.zeros(D)
    per = max(1, n // n_weekends)
    for g in range(n_weekends):
        true = mu + f_sd * rng.standard_normal(D)
        if grid is None:
            quali = true + fit.GRID_SD * rng.standard_normal(D)
            pos = np.argsort(np.argsort(quali)) + 1
        else:
            pos = np.asarray(grid)
        grid_sum += pos
        used = np.zeros((D, len(COMPOUNDS)), bool)
        used[:, CIDX["MEDIUM"]] = True
        state = RaceState(drivers, 0, total_laps, (pos - 1) * GRID_GAP, np.full(D, CIDX["MEDIUM"]), np.zeros(D), np.zeros(D, int), used, np.ones(D, bool))
        params = circuit_params(circuit, teams, k, base + true, np.full(D, 0.05), noise)
        f = simulate(state, params, n=per, seed=seed * 1000 + g)
        for i in range(D):
            finish[i] += np.bincount(f.finish[:, i] - 1, minlength=D)
    finish /= finish.sum(1, keepdims=True)
    return {
        "win": finish[:, 0],
        "podium": finish[:, :3].sum(1),
        "points": finish[:, :10].sum(1),
        "expected_grid": grid_sum / n_weekends,
        "form": mu,
        "position_probs": finish,
    }


def recent_results_baseline(races: list[Race], before: str, drivers: list[str], last: int = 5) -> dict[str, np.ndarray]:
    """Fair simple rival: how often each driver won / podiumed / scored in their last few races."""
    prior = sorted([r for r in races if r.date < before], key=lambda r: r.date)[-last:]
    out = {}
    for e, k in EVENTS.items():
        pos = [r.results.set_index("driver")["position"] for r in prior]
        hits = np.array([sum(bool(pd.notna(p.get(d)) and p.get(d) <= k) for p in pos) for d in drivers], float)
        p = (hits + 0.5 * k / len(drivers)) / (len(prior) + 0.5)
        out[e] = np.clip(p * (k / p.sum()), 0, 1)
    return out


def backtest(years=(2024, 2025, 2026), n: int = 4000) -> dict:
    races = sorted(all_races(), key=lambda r: r.date)
    fx = load_facts(races)
    rows = []
    t0 = time.time()
    for race in races:
        if race.year not in years or race.source != "openf1":
            continue
        k = Knowledge.from_history([f for f in fx.values() if f["date"] < race.date])
        drivers, teams = list(race.results["driver"]), list(race.results["team"])
        base = base_lap(races, race.circuit, race.date)
        pre = forecast(drivers, teams, race.circuit, race.total_laps, k, base, n=n)
        grid = race.results["grid"].fillna(len(drivers)).astype(int).tolist()
        post = forecast(drivers, teams, race.circuit, race.total_laps, k, base, n=n, grid=grid)
        base_p = recent_results_baseline(races, race.date, drivers)
        final = race.results.set_index("driver")["position"]
        for i, d in enumerate(drivers):
            for e, kk in EVENTS.items():
                y = int(pd.notna(final.get(d)) and final.get(d) <= kk)
                rows.append({"race": race.key, "name": race.name, "driver": d, "event": e, "y": y,
                             "pre": float(pre[e][i]), "post": float(post[e][i]), "recent": float(base_p[e][i])})
        print(f"{race.key} {race.name:28s} {time.time() - t0:6.0f}s", flush=True)
    df = pd.DataFrame(rows)
    out = {"n_races": int(df["race"].nunique()), "by_event": []}
    for e, g in df.groupby("event"):
        r = {"event": e}
        for m in ("pre", "post", "recent"):
            r[f"{m}_brier"], r[f"{m}_logloss"] = score(g[m].to_numpy(), g["y"].to_numpy())
        out["by_event"].append(r)
    wins = df[(df["event"] == "win")]
    fav = wins.loc[wins.groupby("race")["pre"].idxmax()]
    out["favourite_won"] = float(fav["y"].mean())  # how often the pre-qualifying favourite actually won
    out["generated"] = time.strftime("%Y-%m-%d %H:%M")
    OUT.mkdir(exist_ok=True)
    df.to_csv(OUT / "forecast_predictions.csv", index=False)
    (WEB / "forecast-scorecard.json").write_text(json.dumps(out))
    return out


def jolpica_grid(year: int, rnd: int, drivers: list[str]) -> list[int]:
    """Qualifying order from Jolpica (published a few hours after qualifying). Grid penalties are not applied:
    shortcut: qualifying position stands in for the grid; pass --grid with the official grid if penalties change it."""
    import requests

    r = requests.get(f"https://api.jolpi.ca/ergast/f1/{year}/{rnd}/qualifying.json?limit=100", timeout=30, headers={"User-Agent": "stintcast-research/0.1"})
    r.raise_for_status()
    races = r.json()["MRData"]["RaceTable"]["Races"]
    if not races:
        raise SystemExit(f"Jolpica has no qualifying results for {year} round {rnd} yet")
    pos = {q["Driver"]["driverId"]: int(q["position"]) for q in races[0]["QualifyingResults"]}
    missing = [d for d in drivers if d not in pos]
    nxt = len(pos)
    for d in missing:  # entered but no qualifying time: back of the grid
        nxt += 1
        pos[d] = nxt
    return [pos[d] for d in drivers]


def upcoming(a) -> dict:
    races = sorted(all_races(), key=lambda r: r.date)
    fx = load_facts(races)
    entry = next(r for r in races if r.key == a.entry)
    k = Knowledge.from_history([f for f in fx.values() if f["date"] < a.date])
    drivers, teams = list(entry.results["driver"]), list(entry.results["team"])
    codes = dict(zip(entry.results["driver"], entry.results["code"], strict=False))
    grid = None
    if a.grid_round:
        grid = jolpica_grid(int(a.date[:4]), a.grid_round, drivers)
    elif a.grid:
        g = json.loads(Path(a.grid).read_text())  # {"driver_id": position}
        grid = [int(g[d]) for d in drivers]
    res = forecast(drivers, teams, a.circuit, a.laps, k, base_lap(races, a.circuit, a.date), n=a.n, grid=grid)
    order = np.argsort(-res["win"])
    data = {
        "race": {"name": a.name, "date": a.date, "circuit": a.circuit, "laps": a.laps},
        "stage": "after qualifying" if grid else "before qualifying",
        "generated": time.strftime("%Y-%m-%d %H:%M"),
        "historyRaces": k.n_races,
        "futures": a.n,
        "drivers": [
            {
                "id": drivers[i], "code": codes[drivers[i]], "team": teams[i],
                "win": round(float(res["win"][i]), 4), "podium": round(float(res["podium"][i]), 4), "points": round(float(res["points"][i]), 4),
                "expectedGrid": round(float(res["expected_grid"][i]), 1), "form": round(float(res["form"][i]), 3),
                "grid": grid[i] if grid else None,
            }
            for i in order
        ],
    }
    (WEB / "upcoming.json").write_text(json.dumps(data, indent=1, allow_nan=False))
    return data


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    u = sub.add_parser("upcoming")
    u.add_argument("--entry", required=True, help="race key whose entry list to use, e.g. 2026-22")
    u.add_argument("--circuit", required=True)
    u.add_argument("--laps", type=int, required=True)
    u.add_argument("--date", required=True)
    u.add_argument("--name", required=True)
    u.add_argument("--grid", help="JSON file {driver_id: grid position}, after qualifying")
    u.add_argument("--grid-round", type=int, help="take the grid from Jolpica qualifying results of this round")
    u.add_argument("--n", type=int, default=20_000)
    b = sub.add_parser("backtest")
    b.add_argument("--n", type=int, default=4000)
    a = ap.parse_args()
    if a.cmd == "upcoming":
        d = upcoming(a)
        print(f"{d['race']['name']} ({d['stage']}), learned from {d['historyRaces']} races")
        for x in d["drivers"][:10]:
            print(f"  {x['code']:4s} win {x['win']:6.1%}  podium {x['podium']:6.1%}  points {x['points']:6.1%}  exp. grid {x['expectedGrid']:4.1f}")
    else:
        s = backtest(n=a.n)
        print(f"\n{s['n_races']} races; pre-qualifying favourite won {s['favourite_won']:.0%}")
        for r in s["by_event"]:
            print(f"  {r['event']:7s} Brier  pre-quali {r['pre_brier']:.4f}  post-quali {r['post_brier']:.4f}  recent-results {r['recent_brier']:.4f}")


if __name__ == "__main__":
    main()

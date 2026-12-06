"""Forecast a race before it starts.

Before qualifying: each simulated weekend draws every driver's true pace from recent form (with
uncertainty), simulates qualifying from it, then plays the race out at this circuit with its learned
safety-car, crash, failure, pit-loss, tyre and overtaking rates. After qualifying, pass the real grid.

  python -m stintcast.forecast upcoming --entry 2026-22 --circuit yas_marina --laps 58 \
      --date 2026-12-06 --name "Abu Dhabi Grand Prix" [--grid grid.json]
  python -m stintcast.forecast backtest      # every 2024-26 race from form alone, scored
  python -m stintcast.forecast quali-backtest  # qualifying forecasts (pole, Q3, out in Q1) scored against the grid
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
DRIFT = 0.15  # s of pace drift per race between the form and the forecast race: tuned on 2023-25, flat on 2026


def base_lap(races: list[Race], circuit: str, before: str) -> float:
    """Typical green lap time at this circuit from the latest earlier race there (sets SC lap times etc.)."""
    there = [r for r in races if r.circuit == circuit and r.date < before]
    src = max(there, key=lambda r: r.date) if there else None
    laps = src.laps if src is not None else pd.concat([r.laps for r in races[-5:]])
    return float(laps.loc[laps["clean"], "lap_time"].median())


def forecast(drivers: list[str], teams: list[str], circuit: str, total_laps: int, k: Knowledge, base: float,
             n: int = 10_000, grid: list[int] | None = None, n_weekends: int = 40, seed: int = 1, ahead: int = 0) -> dict:
    """Win / podium / points chances and expected grid for a race not yet started."""
    rng = np.random.default_rng(seed)
    D = len(drivers)
    mu, w = k.form(drivers, teams)
    f_var = fit.FORM_SD**2 + 0.25 / (w + 0.5) + DRIFT**2 * ahead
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


def q2_size(d: int) -> int:
    """Cars that make it out of Q1: six drop out with a 22-car field, five with 20."""
    return d - 6 if d >= 22 else 15


def qualifying(drivers: list[str], teams: list[str], k: Knowledge, n: int = 20_000, seed: int = 2, ahead: int = 0) -> np.ndarray:
    """[driver][position-1] qualifying chances: weekend pace from recent form, plus one lap's luck (as in forecast)."""
    rng = np.random.default_rng(seed)
    D = len(drivers)
    mu, w = k.form(drivers, teams)
    f_sd = np.sqrt(fit.FORM_SD**2 + 0.25 / (w + 0.5) + DRIFT**2 * ahead)
    lap = mu + f_sd * rng.standard_normal((n, D)) + fit.GRID_SD * rng.standard_normal((n, D))
    pos = lap.argsort(1).argsort(1)
    return np.stack([np.bincount(pos[:, i], minlength=D) for i in range(D)]) / n


def quali_events(probs: np.ndarray) -> dict[str, np.ndarray]:
    D = probs.shape[0]
    return {"pole": probs[:, 0], "q3": probs[:, :10].sum(1), "q1out": probs[:, q2_size(D):].sum(1)}


def quali_backtest(years=(2024, 2025, 2026)) -> dict:
    """Every race's qualifying forecast from form alone, scored against the starting grid (pit-lane starts left out)."""
    races = sorted(all_races(), key=lambda r: r.date)
    fx = load_facts(races)
    rows = []
    for race in races:
        if race.year not in years:
            continue
        k = Knowledge.from_history([f for f in fx.values() if f["date"] < race.date])
        if not k.recent:
            continue
        drivers, teams = list(race.results["driver"]), list(race.results["team"])
        D = len(drivers)
        ev = quali_events(qualifying(drivers, teams, k, n=8000))
        prior = [r.results.set_index("driver")["grid"] for r in races if r.date < race.date][-5:]
        grid = race.results.set_index("driver")["grid"]
        for i, d in enumerate(drivers):
            g = grid.get(d)
            if pd.isna(g) or g <= 0:
                continue
            past = [p.get(d) for p in prior if pd.notna(p.get(d)) and p.get(d) > 0]
            for e, hit in (("pole", lambda x: x == 1), ("q3", lambda x: x <= 10), ("q1out", lambda x, D=D: x > q2_size(D))):
                rate = {"pole": 1 / D, "q3": 10 / D, "q1out": (D - q2_size(D)) / D}[e]
                recent = (sum(hit(x) for x in past) + rate) / (len(past) + 1)  # last five grids, pulled to the base rate
                rows.append({"race": race.key, "driver": d, "event": e, "y": int(hit(g)), "model": float(ev[e][i]), "recent": recent})
    df = pd.DataFrame(rows)
    OUT.mkdir(exist_ok=True)
    df.to_csv(OUT / "quali_predictions.csv", index=False)
    out = {"n_races": int(df["race"].nunique()), "by_event": [], "generated": time.strftime("%Y-%m-%d %H:%M")}
    for e, g in df.groupby("event"):
        r = {"event": e}
        for m in ("model", "recent"):
            r[f"{m}_brier"], r[f"{m}_logloss"] = score(g[m].to_numpy(), g["y"].to_numpy())
        out["by_event"].append(r)
    poles = df[df["event"] == "pole"]
    out["favourite_pole"] = float(poles.loc[poles.groupby("race")["model"].idxmax(), "y"].mean())
    (WEB / "quali-scorecard.json").write_text(json.dumps(out, allow_nan=False))
    return out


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
    grid = None
    if a.grid_round:
        grid = jolpica_grid(int(a.date[:4]), a.grid_round, list(entry.results["driver"]))
    elif a.grid:
        g = json.loads(Path(a.grid).read_text())  # {"driver_id": position}
        grid = [int(g[d]) for d in entry.results["driver"]]
    data = build(races, fx, entry, a.circuit, a.laps, a.date, a.name, a.n, grid=grid)
    (WEB / "upcoming.json").write_text(json.dumps(data, indent=1, allow_nan=False))
    return data


def build(races: list[Race], fx: dict, entry: Race, circuit: str, laps: int, date: str, name: str, n: int,
          grid: list[int] | None = None, ahead: int = 0) -> dict:
    """Qualifying and race forecast for one race, from everything known before `date`."""
    k = Knowledge.from_history([f for f in fx.values() if f["date"] < date])
    drivers, teams = list(entry.results["driver"]), list(entry.results["team"])
    codes = dict(zip(entry.results["driver"], entry.results["code"], strict=False))
    a = argparse.Namespace(circuit=circuit, laps=laps, date=date, name=name, n=n)
    res = forecast(drivers, teams, a.circuit, a.laps, k, base_lap(races, a.circuit, a.date), n=a.n, grid=grid, ahead=ahead)
    order = np.argsort(-res["win"])
    q = qualifying(drivers, teams, k, n=a.n, ahead=ahead)
    qe = quali_events(q)
    _, form_w = k.form(drivers, teams)
    form_sd = np.sqrt(fit.FORM_SD**2 + 0.25 / (form_w + 0.5) + DRIFT**2 * ahead)  # as in qualifying(): lets the browser rerun it
    c, D, T = a.circuit, len(drivers), a.laps
    crash = k.crash.get(c, k.crash_global)
    mech = np.array([k.mech_team.get(t, k.mech_global) for t in teams])
    circuit = {  # what this circuit's history says, per race (learned from earlier races only)
        "safetyCars": round(float(k.sc_rate.get(c, k.sc_global) * T), 2),
        "vscs": round(float(k.vsc_rate.get(c, k.vsc_global) * T), 2),
        "pitLoss": round(float(k.pit_loss.get(c, k.pit_loss_global)), 1),
        "crashChance": round(float(1 - (1 - crash) ** (D * T)), 3),
        "failuresExpected": round(float(mech.sum() * T), 2),
        "rainChance": round(float(1 - (1 - k.rain_onset.get(c, k.rain_onset_global)) ** T), 3),
        "passDelta": round(float(k.overtake_d0.get(c, k.overtake_global)), 2),
        "racesHere": sum(1 for f in fx.values() if f["circuit"] == c and f["date"] < a.date),
    }
    data = {
        "circuit": circuit,
        "race": {"name": a.name, "date": a.date, "circuit": a.circuit, "laps": a.laps},
        "stage": "after qualifying" if grid else "before qualifying",
        "generated": time.strftime("%Y-%m-%d %H:%M"),
        "historyRaces": k.n_races,
        "futures": a.n,
        "q2Size": q2_size(D),
        "qualiLuck": fit.GRID_SD,
        "drivers": [
            {
                "id": drivers[i], "code": codes[drivers[i]], "team": teams[i],
                "win": round(float(res["win"][i]), 4), "podium": round(float(res["podium"][i]), 4), "points": round(float(res["points"][i]), 4),
                "expectedGrid": round(float(res["expected_grid"][i]), 1), "form": round(float(res["form"][i]), 3),
                "grid": grid[i] if grid else None,
                "quali": {
                    "pole": round(float(qe["pole"][i]), 4), "q3": round(float(qe["q3"][i]), 4), "q1out": round(float(qe["q1out"][i]), 4),
                    "expected": round(float((q[i] * np.arange(1, D + 1)).sum()), 1),
                    "probs": [round(float(x), 4) for x in q[i]],
                    "formSd": round(float(form_sd[i]), 4),
                },
            }
            for i in order
        ],
    }
    data["racesAhead"] = ahead
    return data


def season(a) -> dict:
    """Forecast every round of a future season with today's form and line-up, wider the further ahead it is."""
    cal = json.loads(Path(a.calendar).read_text())
    races = sorted(all_races(), key=lambda r: r.date)
    fx = load_facts(races)
    entry = races[-1]  # latest line-up
    now = races[-1].date
    first = int(a.ahead_of_first)  # races still to run before round 1 (e.g. this season's finale)
    out = WEB / "season" / str(cal["year"])
    out.mkdir(parents=True, exist_ok=True)
    index = []
    for r in cal["rounds"]:
        there = [x for x in races if x.circuit == r["circuit"]]
        laps = r.get("laps") or max(there, key=lambda x: x.date).total_laps
        data = build(races, fx, entry, r["circuit"], laps, f"{now}T99", r["name"], a.n, ahead=first + r["round"] - 1)
        data["race"]["date"] = r["date"]
        data.update(stage="projected", sprint=bool(r.get("sprint")), round=r["round"], formAsOf=now, lineUpFrom=entry.name + f" {entry.year}")
        key = f"{cal['year']}-{r['round']:02d}"
        (out / f"{key}.json").write_text(json.dumps(data, indent=1, allow_nan=False))
        fav = data["drivers"][0]
        index.append({"key": key, "round": r["round"], "name": r["name"], "date": r["date"], "circuit": r["circuit"], "sprint": bool(r.get("sprint")),
                      "racesHere": data["circuit"]["racesHere"], "favourite": fav["code"], "favouriteWin": fav["win"]})
        print(f"{key} {r['name']:28s} {laps} laps  {fav['code']} {fav['win']:.1%}", flush=True)
    (out / "index.json").write_text(json.dumps({"year": cal["year"], "formAsOf": now, "lineUpFrom": f"{entry.name} {entry.year}", "rounds": index}, indent=1))
    return {"rounds": len(index)}


def score_published(a) -> dict:
    """How a forecast did, scored from the file exactly as it was published before the race."""
    f = json.loads(Path(a.forecast).read_text())
    races = sorted(all_races(), key=lambda r: r.date)
    race = next(r for r in races if r.key == a.race)
    if f["race"]["date"] != race.date:
        raise SystemExit(f"that forecast is for {f['race']['date']}, not {race.key} ({race.date})")
    D = {d["id"]: d for d in f["drivers"]}
    ids = list(race.results["driver"])
    if set(ids) != set(D):
        raise SystemExit(f"line-up changed: {sorted(set(ids) ^ set(D))}")
    pos = race.results.set_index("driver")["position"]
    quali = dict(zip(ids, jolpica_grid(race.year, race.round, ids), strict=True))
    recent = recent_results_baseline(races, race.date, ids)
    grids = [r.results.set_index("driver")["grid"] for r in races if r.date < race.date][-5:]
    n, q2 = len(ids), q2_size(len(ids))
    out = []
    for e, k in EVENTS.items():
        y = np.array([pd.notna(pos[d]) and pos[d] <= k for d in ids], float)
        out.append((e, np.array([D[d][e] for d in ids]), recent[e], k / n, y))
    for e, hit, k in (("pole", lambda x: x == 1, 1), ("q3", lambda x: x <= 10, 10), ("q1out", lambda x: x > q2, n - q2)):
        past = {d: [g[d] for g in grids if d in g and g[d] > 0] for d in ids}  # last five grids, as in quali_backtest
        rival = np.array([(sum(hit(x) for x in past[d]) + k / n) / (len(past[d]) + 1) for d in ids])
        out.append((e, np.array([D[d]["quali"][e] for d in ids]), rival, k / n, np.array([hit(quali[d]) for d in ids], float)))
    codes = {d: D[d]["code"] for d in ids}
    rank = [d["id"] for d in f["drivers"]]  # published order: most likely winner first
    winner, pole = min(ids, key=lambda d: pos[d] if pd.notna(pos[d]) else 99), min(ids, key=quali.get)
    pole_rank = sorted(ids, key=lambda d: -D[d]["quali"]["pole"])
    top10 = {d for d in ids if quali[d] <= 10}
    # what the live engine said about the eventual winner with a quarter of the race left (run the backtest first)
    bt = pd.read_csv(OUT / "backtest_predictions.csv")
    late = bt[(bt["race"] == race.key) & (bt["event"] == "win") & (bt["checkpoint"] == 0.75) & (bt["driver"] == winner)]["blend"]
    data = {
        "late": float(late.iloc[0]) if len(late) else None,
        "race": race.key, "name": race.name, "year": race.year, "published": f["generated"], "stage": f["stage"],
        "favourite": {"code": codes[rank[0]], "win": D[rank[0]]["win"], "finish": int(pos[rank[0]]) if pd.notna(pos[rank[0]]) else None},
        "winner": {"code": codes[winner], "win": D[winner]["win"], "rank": rank.index(winner) + 1},
        "podium": [codes[d] for d in sorted(ids, key=lambda d: pos[d] if pd.notna(pos[d]) else 99)[:3]],
        "pole": {"code": codes[pole], "chance": D[pole]["quali"]["pole"], "rank": pole_rank.index(pole) + 1},
        "q3": {"right": len(top10 & set(sorted(ids, key=lambda d: -D[d]["quali"]["q3"])[:10])), "of": 10},
        "q1out": {"right": len({d for d in ids if quali[d] > q2} & set(sorted(ids, key=lambda d: -D[d]["quali"]["q1out"])[: n - q2])), "of": n - q2},
        "by_event": [{"event": e, "model_brier": float(((p - y) ** 2).mean()), "recent_brier": float(((r - y) ** 2).mean()),
                      "equal_brier": float(((u - y) ** 2).mean())} for e, p, r, u, y in out],
    }
    (WEB / "forecast-result.json").write_text(json.dumps(data, indent=1, allow_nan=False))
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
    sub.add_parser("quali-backtest")
    sp = sub.add_parser("score")
    sp.add_argument("--forecast", required=True, help="the published forecast file, unchanged")
    sp.add_argument("--race", required=True, help="race key, e.g. 2026-23")
    se = sub.add_parser("season")
    se.add_argument("--calendar", required=True, help="JSON: {year, rounds: [{round, name, circuit, date, sprint, laps?}]}")
    se.add_argument("--ahead-of-first", type=int, default=0, help="races still to run before round 1")
    se.add_argument("--n", type=int, default=8000)
    a = ap.parse_args()
    if a.cmd == "score":
        print(json.dumps(score_published(a), indent=1))
        return
    if a.cmd == "season":
        season(a)
        return
    if a.cmd == "quali-backtest":
        s = quali_backtest()
        print(f"{s['n_races']} races; qualifying favourite took pole {s['favourite_pole']:.0%}")
        for r in s["by_event"]:
            print(f"  {r['event']:6s} Brier  model {r['model_brier']:.4f}  last-five-grids {r['recent_brier']:.4f}")
        return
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

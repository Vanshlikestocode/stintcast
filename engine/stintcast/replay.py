"""Build the JSON a browser needs to replay a race lap by lap with the engine's forecasts.

Each frame uses only what was known after that lap (and parameters learned from earlier races).
Run:  python -m stintcast.replay 2026 1 [--every 1] [--n 3000]
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd

from .backtest import EVENTS, OUT, WARMUP, Blend, History, load_facts, running_order
from .data import Race, all_races, build_race
from .explain import storylines, swings
from .fit import Knowledge, estimate
from .sim import COMPOUNDS, simulate, to_json

WEB = Path(__file__).resolve().parents[2] / "web" / "public" / "replays"


def _r(x, k=3):
    return round(float(x), k)


def actual_chart(race: Race) -> dict:
    laps = race.laps
    pos = laps.pivot_table(index="lap", columns="driver", values="position", aggfunc="first")
    comp = laps.pivot_table(index="lap", columns="driver", values="compound", aggfunc="first") if laps["compound"].notna().any() else None
    drivers = list(race.results["driver"])
    out = {"positions": {}, "compounds": {}, "pits": {}}
    for d in drivers:
        col = pos[d] if d in pos else pd.Series(dtype=float)
        out["positions"][d] = [None if pd.isna(col.get(lap)) else int(col.get(lap)) for lap in range(1, race.total_laps + 1)]
        if comp is not None and d in comp:
            out["compounds"][d] = [None if pd.isna(comp[d].get(lap)) else str(comp[d].get(lap))[0] for lap in range(1, race.total_laps + 1)]
        out["pits"][d] = sorted(int(x) for x in race.pits.loc[race.pits["driver"] == d, "lap"])
    out["track"] = [race.track.get(lap, "green") for lap in range(1, race.total_laps + 1)]
    return out


def build(race: Race, k: Knowledge, every: int = 1, n: int = 3000, history: History | None = None, blend: Blend | None = None) -> dict:
    res = race.results
    frames = []
    for lap in [*range(0, race.total_laps, every)]:
        state, params = estimate(race, lap, k)
        f = simulate(state, params, n=n, seed=lap + 1, track_positions=True)
        win, pod, pts = f.win(), f.top(3), f.top(10)
        order = running_order(race, lap)
        if blend is not None and history is not None:
            # published chances: the simulation blended with how races from these positions usually end
            D, frac = len(state.drivers), lap / race.total_laps
            j = [int(order.get(d, D)) for d in state.drivers]
            hp = {e: np.array([history.prob(frac, x, e, kk / D) for x in j]) for e, kk in EVENTS.items()}
            win, pod, pts = (blend.predict(frac, e, eng, hp[e]) for e, eng in (("win", win), ("podium", pod), ("points", pts)))
            dead = ~state.alive
            win, pod, pts = (np.where(dead, 0.0, x) for x in (win, pod, pts))
        contenders = [state.drivers[i] for i in np.argsort(-pod)[:6]]
        sw = swings(f, top=3)
        frames.append(
            {
                "lap": lap,
                "order": [int(order.get(d, len(order))) for d in state.drivers],
                "win": [_r(x) for x in win],
                "podium": [_r(x) for x in pod],
                "points": [_r(x) for x in pts],
                "dnf": [_r(x) for x in f.dnf.mean(0)],
                "bands": np.rint(f.position_bands).astype(int).tolist() if f.position_bands is not None else [],
                "swings": {
                    d: [{"event": s.event, "p": _r(s.p_event), "if": _r(s.p_if), "ifNot": _r(s.p_if_not)} for s in sw.get(d, [])]
                    for d in contenders
                },
                "storylines": [{"p": _r(s["probability"]), "text": s["text"]} for s in storylines(f, top=4)],
                "tyres": [COMPOUNDS[c][0] for c in state.compound],
                "track": ["green", "sc", "vsc"][state.track],
                "sim": to_json(state, params),  # lets the browser engine answer what-if questions
            }
        )
    return {
        "race": {"key": race.key, "year": race.year, "round": race.round, "name": race.name, "date": race.date, "circuit": race.circuit, "totalLaps": race.total_laps},
        "drivers": [
            {
                "id": r.driver, "code": r.code, "team": r.team, "number": int(r.number),
                "grid": None if pd.isna(r.grid) else int(r.grid),
                "finish": None if pd.isna(r.position) else int(r.position),
                "status": r.status,
            }
            for r in res.itertuples()
        ],
        "actual": actual_chart(race),
        "model": {"historyRaces": k.n_races, "futures": n, "blended": blend is not None},
        "frames": frames,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("year", type=int)
    ap.add_argument("round", type=int)
    ap.add_argument("--every", type=int, default=1)
    ap.add_argument("--n", type=int, default=3000)
    a = ap.parse_args()
    race = build_race(a.year, a.round)
    races = all_races()
    hist = [f for f in load_facts(races).values() if f["date"] < race.date]
    history = History()
    for r in sorted((r for r in races if r.date < race.date), key=lambda r: r.date):
        history.add(r)
    blend = None
    csv = OUT / "backtest_predictions.csv"
    if csv.exists():
        rows = pd.read_csv(csv)
        rows = rows[rows["race"] < race.key]  # keys sort chronologically: only earlier races teach the blend
        if rows["race"].nunique() >= WARMUP:
            blend = Blend(rows)
    t = time.time()
    data = build(race, Knowledge.from_history(hist), every=a.every, n=a.n, history=history, blend=blend)
    WEB.mkdir(parents=True, exist_ok=True)
    path = WEB / f"{race.key}.json"
    path.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))  # NaN is invalid JSON in browsers
    idx_path = WEB / "index.json"
    idx = json.loads(idx_path.read_text()) if idx_path.exists() else {}
    idx[race.key] = {"name": race.name, "date": race.date, "laps": race.total_laps}
    idx_path.write_text(json.dumps(dict(sorted(idx.items())), indent=1))
    print(f"{path.name}: {len(data['frames'])} frames, {path.stat().st_size / 1024:.0f} KB, {time.time() - t:.0f}s, history={len(hist)} races")


if __name__ == "__main__":
    main()

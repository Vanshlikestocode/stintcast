"""Time-honest backtest: predict every race from 2023 on using only earlier races, and score it.

For each race and each checkpoint (grid, 25%, 50%, 75% distance) three forecasters give every driver
a probability to win, finish on the podium and score points:
  engine   - the Monte Carlo simulator with parameters learned from earlier races
  order    - "the order holds": whoever is ahead now stays ahead
  history  - how often the car in position j at this stage historically finished top-k
Scores: Brier score and log-loss (probabilities clipped to [0.01, 0.99] for every forecaster),
plus calibration tables. Run:  python -m stintcast.backtest [--n 3000] [--years 2023 2024 2025 2026]
"""

from __future__ import annotations

import argparse
import json
import pickle
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

from .data import Race, all_races
from .fetch import CACHE
from .fit import Knowledge, estimate, facts
from .sim import simulate

CHECKPOINTS = (0.0, 0.25, 0.5, 0.75)
EVENTS = {"win": 1, "podium": 3, "points": 10}
OUT = Path(__file__).resolve().parents[2] / "reports"


def running_order(race: Race, lap: int) -> pd.Series:
    """Position of each driver after `lap` laps (grid order at lap 0; retirements last)."""
    res = race.results.set_index("driver")
    if lap == 0:
        return res["grid"].fillna(99).rank(method="first").astype(int)
    pos = race.laps[race.laps["lap"] == lap].set_index("driver")["position"].astype(float).dropna()
    out = pd.Series(len(res), index=res.index, dtype=float)
    out.loc[pos.index.intersection(out.index)] = pos
    return out.rank(method="first").astype(int)


def final_top(race: Race) -> dict[str, dict[str, int]]:
    res = race.results.set_index("driver")["position"]
    return {e: {d: int(pd.notna(p) and p <= k) for d, p in res.items()} for e, k in EVENTS.items()}


class History:
    """P(finish top-k | position j at checkpoint c), learned from earlier races with Laplace smoothing."""

    def __init__(self):
        self.n = defaultdict(lambda: np.zeros(2))

    def add(self, race: Race) -> None:
        top = final_top(race)
        for c in CHECKPOINTS:
            order = running_order(race, round(c * race.total_laps))
            for d, j in order.items():
                for e in EVENTS:
                    self.n[(c, int(j), e)] += (top[e][d], 1)

    def prob(self, c: float, j: int, e: str, prior: float) -> float:
        hit, n = self.n[(c, j, e)]
        return (hit + 2 * prior) / (n + 2)


def score(p: np.ndarray, y: np.ndarray) -> tuple[float, float]:
    q = np.clip(p, 0.01, 0.99)
    return float(np.mean((p - y) ** 2)), float(-np.mean(y * np.log(q) + (1 - y) * np.log(1 - q)))


def load_facts(races: list[Race]) -> dict[str, dict]:
    path = CACHE.parent / "facts.pkl"
    have = pickle.loads(path.read_bytes()) if path.exists() else {}
    for r in races:
        if r.key not in have:
            have[r.key] = facts(r)
    path.write_bytes(pickle.dumps(have))
    return have


def run(years: list[int], n: int, seed: int = 7) -> dict:
    races = all_races(range(2019, 2027))
    fx = load_facts(races)
    hist = History()
    rows = []
    t0 = time.time()
    for race in sorted(races, key=lambda r: r.date):
        if race.year in years and race.source == "openf1":
            prior_facts = [f for f in fx.values() if f["date"] < race.date]
            k = Knowledge.from_history(prior_facts)
            top = final_top(race)
            for c in CHECKPOINTS:
                lap = round(c * race.total_laps)
                state, params = estimate(race, lap, k)
                fut = simulate(state, params, n=n, seed=seed)
                order = running_order(race, lap)
                probs = {"win": fut.win(), "podium": fut.top(3), "points": fut.top(10)}
                for i, d in enumerate(state.drivers):
                    j = int(order.get(d, len(order)))
                    for e, kk in EVENTS.items():
                        rows.append(
                            {
                                "race": race.key, "name": race.name, "checkpoint": c, "driver": d, "event": e, "y": top[e][d],
                                "engine": float(probs[e][i]),
                                "order": float(j <= kk),
                                "history": hist.prob(c, j, e, kk / len(order)),
                            }
                        )
            print(f"{race.key} {race.name:28s} history={len(prior_facts):3d} races  {time.time() - t0:6.0f}s", flush=True)
        hist.add(race)
    return summarise(pd.DataFrame(rows))


def summarise(df: pd.DataFrame) -> dict:
    out = {"n_races": int(df["race"].nunique()), "by_checkpoint": [], "calibration": {}}
    for (c, e), g in df.groupby(["checkpoint", "event"]):
        row = {"checkpoint": c, "event": e, "n": len(g)}
        for m in ("engine", "order", "history"):
            row[f"{m}_brier"], row[f"{m}_logloss"] = score(g[m].to_numpy(), g["y"].to_numpy())
        out["by_checkpoint"].append(row)
    bins = np.linspace(0, 1, 11)
    for m in ("engine", "history"):
        b = np.clip(np.digitize(df[m], bins) - 1, 0, 9)
        cal = df.assign(b=b).groupby("b").agg(pred=(m, "mean"), obs=("y", "mean"), n=("y", "size")).reset_index()
        out["calibration"][m] = cal.to_dict("records")
    out["races"] = sorted(df["race"].unique().tolist())
    out["generated"] = time.strftime("%Y-%m-%d %H:%M")
    # biggest surprises: confident engine calls (win) that went the other way
    wins = df[(df["event"] == "win") & (df["checkpoint"] >= 0.5)]
    miss = wins.assign(err=(wins["engine"] - wins["y"]).abs()).sort_values("err", ascending=False).head(8)
    out["misses"] = miss[["race", "name", "checkpoint", "driver", "engine", "y"]].to_dict("records")
    OUT.mkdir(exist_ok=True)
    df.to_csv(OUT / "backtest_predictions.csv", index=False)
    (OUT / "backtest_summary.json").write_text(json.dumps(out, indent=2))
    web = OUT.parent / "web" / "public"
    if web.exists():
        (web / "scorecard.json").write_text(json.dumps(out))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=3000)
    ap.add_argument("--years", type=int, nargs="+", default=[2023, 2024, 2025, 2026])
    a = ap.parse_args()
    s = run(a.years, a.n)
    print(f"\n{s['n_races']} races")
    print(f"{'checkpoint':>10} {'event':>7} | {'engine':>8} {'history':>8} {'order':>8}   (Brier, lower is better)")
    for r in s["by_checkpoint"]:
        print(f"{r['checkpoint']:>10.2f} {r['event']:>7} | {r['engine_brier']:8.4f} {r['history_brier']:8.4f} {r['order_brier']:8.4f}")


if __name__ == "__main__":
    main()

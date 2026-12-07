"""Time-honest backtest: predict every race from 2023 on using only earlier races, and score it.

For each race and each checkpoint (grid, 25%, 50%, 75% distance) four forecasters give every driver
a probability to win, finish on the podium and score points:
  engine   - the Monte Carlo simulator with parameters learned from earlier races
  order    - "the order holds": whoever is ahead now stays ahead
  history  - how often the car in position j at this stage historically finished top-k
  blend    - Stintcast's published number: a logistic combination of engine and history, fitted only
             on earlier races (the first WARMUP races have no blend yet and are left out of all scores)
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
from scipy.optimize import brentq, minimize
from scipy.special import expit

from .data import Race, all_races
from .fetch import CACHE
from .fit import Knowledge, estimate, facts
from .sim import simulate

CHECKPOINTS = (0.0, 0.25, 0.5, 0.75)
HIST_STEP = 0.05  # history table resolution in race distance (checkpoints fall on this grid)
SIM_SHARE = 0.15  # of the published chance that is the simulation's own: chosen on 2023-24, checked on 2025-26
WARMUP = 10  # races before the blend has enough history to be fitted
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


def _bin(frac: float) -> float:
    return round(round(min(frac, 1 - HIST_STEP) / HIST_STEP) * HIST_STEP, 2)


class History:
    """P(finish top-k | position j at this share of the race), learned from earlier races with Laplace smoothing."""

    def __init__(self):
        self.n = defaultdict(lambda: np.zeros(2))

    def add(self, race: Race) -> None:
        top = final_top(race)
        for c in np.arange(0, 1, HIST_STEP):
            order = running_order(race, round(c * race.total_laps))
            for d, j in order.items():
                for e in EVENTS:
                    self.n[(_bin(c), int(j), e)] += (top[e][d], 1)

    def prob(self, frac: float, j: int, e: str, prior: float) -> float:
        hit, n = self.n[(_bin(frac), j, e)]
        return (hit + 2 * prior) / (n + 2)


def _logit(p):
    p = np.clip(np.asarray(p, float), 1e-3, 1 - 1e-3)
    return np.log(p / (1 - p))


class Blend:
    """Per event: logistic combination of engine and history log-odds, weights varying with race progress."""

    def __init__(self, rows: pd.DataFrame):
        self.coef = {e: self._fit(rows[rows["event"] == e]) for e in EVENTS}

    @staticmethod
    def _x(frac, engine, history) -> np.ndarray:
        le, lh, f = _logit(engine), _logit(history), np.broadcast_to(np.asarray(frac, float), np.shape(engine))
        return np.column_stack([np.ones(len(le)), le, lh, f * le, f * lh])

    def _fit(self, g: pd.DataFrame) -> np.ndarray:
        X, y = self._x(g["checkpoint"].to_numpy(), g["engine"].to_numpy(), g["history"].to_numpy()), g["y"].to_numpy()

        def nll(b):
            z = X @ b
            return float(np.sum(np.logaddexp(0, z) - y * z) + 0.5 * np.sum(b[1:] ** 2))

        return minimize(nll, np.array([0.0, 0.5, 0.5, 0.0, 0.0]), method="L-BFGS-B").x

    def predict(self, frac: float, event: str, engine, history) -> np.ndarray:
        """Blended probabilities for one race moment; odds shifted so the expected number of top-k finishers is k.

        Engine and history mostly see the same thing (who is in front), so adding their log-odds counts it twice and
        rules drivers out too confidently. Keeping a share of the simulation's own chance puts the long shots back.
        """
        z = self._x(frac, engine, history) @ self.coef[event]
        k = min(EVENTS[event], len(z) - 1e-6)
        c = brentq(lambda c: expit(z + c).sum() - k, -60, 60)
        return (1 - SIM_SHARE) * expit(z + c) + SIM_SHARE * np.asarray(engine, float)


def score(p: np.ndarray, y: np.ndarray) -> tuple[float, float]:
    q = np.clip(p, 1e-4, 1 - 1e-4)  # a tight clip: a wider one hid that near-zero chances were too low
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
    return summarise(add_blend(pd.DataFrame(rows)))


def add_blend(df: pd.DataFrame) -> pd.DataFrame:
    """Blend column, time-honest: each race's blend is fitted only on the races before it."""
    races = list(dict.fromkeys(df["race"]))  # rows were appended in date order
    parts = []
    for i, r in enumerate(races):
        cur = df[df["race"] == r].copy()
        if i < WARMUP:
            cur["blend"] = np.nan
        else:
            b = Blend(df[df["race"].isin(races[:i])])
            cur["blend"] = np.nan
            for (c, e), g in cur.groupby(["checkpoint", "event"]):
                cur.loc[g.index, "blend"] = b.predict(c, e, g["engine"].to_numpy(), g["history"].to_numpy())
        parts.append(cur)
    return pd.concat(parts)


METHODS = ("blend", "engine", "history", "order")


def summarise(df: pd.DataFrame) -> dict:
    all_rows = df
    df = df.dropna(subset=["blend"])  # every method is scored on the same races (after the warm-up)
    out = {"n_races": int(df["race"].nunique()), "warmup": WARMUP, "by_checkpoint": [], "calibration": {}}
    for (c, e), g in df.groupby(["checkpoint", "event"]):
        row = {"checkpoint": c, "event": e, "n": len(g)}
        for m in METHODS:
            row[f"{m}_brier"], row[f"{m}_logloss"] = score(g[m].to_numpy(), g["y"].to_numpy())
        out["by_checkpoint"].append(row)
    bins = np.linspace(0, 1, 11)
    for m in ("blend", "engine", "history"):
        b = np.clip(np.digitize(df[m], bins) - 1, 0, 9)
        cal = df.assign(b=b).groupby("b").agg(pred=(m, "mean"), obs=("y", "mean"), n=("y", "size")).reset_index()
        out["calibration"][m] = cal.to_dict("records")
    # long shots: drivers given under 1% to win, counted at every stage
    long = df[(df["event"] == "win") & (df["blend"] < 0.01)]
    out["longshots"] = {"n": len(long), "expected": float(long["blend"].sum()), "won": int(long["y"].sum())}
    out["races"] = sorted(df["race"].unique().tolist())
    out["generated"] = time.strftime("%Y-%m-%d %H:%M")
    # biggest misses: winners given the lowest published chance from half distance on
    wins = df[(df["event"] == "win") & (df["checkpoint"] >= 0.5) & (df["y"] == 1)]
    miss = wins.sort_values("blend").head(8)
    out["misses"] = miss[["race", "name", "checkpoint", "driver", "blend", "engine", "y"]].to_dict("records")
    OUT.mkdir(exist_ok=True)
    all_rows.to_csv(OUT / "backtest_predictions.csv", index=False)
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
    print(f"{'checkpoint':>10} {'event':>7} | {'blend':>8} {'engine':>8} {'history':>8} {'order':>8}   (Brier, lower is better)")
    for r in s["by_checkpoint"]:
        print(f"{r['checkpoint']:>10.2f} {r['event']:>7} | {r['blend_brier']:8.4f} {r['engine_brier']:8.4f} {r['history_brier']:8.4f} {r['order_brier']:8.4f}")


if __name__ == "__main__":
    main()

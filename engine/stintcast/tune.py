"""Tune the pre-race pace prior on 2023-2024 races, then check the choice on 2025-2026 (held out).

python -m stintcast.tune
"""

from __future__ import annotations

import itertools

import numpy as np

from . import fit
from .backtest import EVENTS, final_top, load_facts, running_order  # noqa: F401
from .data import all_races
from .fit import Knowledge, estimate
from .sim import simulate


def score(races, fx, checkpoints=(0.0, 0.25), n=1000) -> float:
    err, m = 0.0, 0
    for race in races:
        k = Knowledge.from_history([f for f in fx.values() if f["date"] < race.date])
        top = final_top(race)
        for c in checkpoints:
            s, p = estimate(race, round(c * race.total_laps), k)
            f = simulate(s, p, n=n, seed=5)
            for e, kk in EVENTS.items():
                prob = (f.finish <= kk).mean(0)
                y = np.array([top[e][d] for d in s.drivers])
                err += float(((prob - y) ** 2).mean())
                m += 1
    return err / m


def main():
    races = [r for r in all_races() if r.source == "openf1"]
    fx = load_facts(races)
    train = [r for r in races if r.year <= 2024]
    test = [r for r in races if r.year >= 2025]
    results = []
    for step, sd in itertools.product((0.06, 0.12, 0.2, 0.3), (0.6, 0.4, 0.25)):
        fit.GRID_STEP, fit.PRIOR_SD = step, sd
        s = score(train, fx)
        results.append((s, step, sd))
        print(f"grid_step={step:.2f} prior_sd={sd:.2f}  train Brier {s:.5f}", flush=True)
    best = min(results)
    fit.GRID_STEP, fit.PRIOR_SD = best[1], best[2]
    print(f"\nbest on 2023-24: grid_step={best[1]} prior_sd={best[2]}")
    for label, (step, sd) in {"current": (0.06, 0.6), "tuned": (best[1], best[2])}.items():
        fit.GRID_STEP, fit.PRIOR_SD = step, sd
        print(f"held-out 2025-26 {label:8s}: Brier {score(test, fx):.5f}", flush=True)


if __name__ == "__main__":
    main()

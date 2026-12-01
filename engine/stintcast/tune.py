"""Tune how much the pre-race prior trusts recent form vs the grid on 2023-2024, check on 2025-2026 (held out).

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
    for f_sd, g_sd in itertools.product((0.2, 0.35, 0.6), (0.2, 0.3, 0.45)):
        fit.FORM_SD, fit.GRID_SD = f_sd, g_sd
        s = score(train, fx)
        results.append((s, f_sd, g_sd))
        print(f"form_sd={f_sd:.2f} grid_sd={g_sd:.2f}  train Brier {s:.5f}", flush=True)
    best = min(results)
    print(f"\nbest on 2023-24: form_sd={best[1]} grid_sd={best[2]}")
    for label, (f_sd, g_sd) in {"grid only": (99.0, 0.25), "current": (0.35, 0.30), "tuned": (best[1], best[2])}.items():
        fit.FORM_SD, fit.GRID_SD = f_sd, g_sd
        print(f"held-out 2025-26 {label:9s}: Brier {score(test, fx):.5f}", flush=True)


if __name__ == "__main__":
    main()

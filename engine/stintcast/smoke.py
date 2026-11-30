"""Quick end-to-end look at one race:  python -m stintcast.smoke 2026 5 0.5"""

from __future__ import annotations

import sys
import time

import pandas as pd

from .backtest import load_facts, running_order
from .data import all_races, build_race
from .explain import pit_options, storylines, swings
from .fit import Knowledge, estimate
from .sim import simulate


def main(year: int, rnd: int, frac: float) -> None:
    race = build_race(year, rnd)
    if race is None:
        sys.exit(f"no data for {year} round {rnd}")
    print(f"{race.name} {race.date}  {race.total_laps} laps  source={race.source}")
    print(f"  laps rows={len(race.laps)} clean={int(race.laps['clean'].sum())} pits={len(race.pits)} track={race.track.value_counts().to_dict()}")
    hist = [f for f in load_facts(all_races()).values() if f["date"] < race.date]
    k = Knowledge.from_history(hist)
    print(f"  learned from {len(hist)} earlier races: pit loss {k.pit_loss.get(race.circuit, k.pit_loss_global):.1f}s, "
          f"SC/lap {k.sc_rate.get(race.circuit, k.sc_global):.4f}, crash/driver-lap {k.crash_global:.5f}, overtake d0 {k.overtake_d0.get(race.circuit, k.overtake_global):.2f}")
    lap = round(frac * race.total_laps)
    state, params = estimate(race, lap, k)
    t = time.perf_counter()
    f = simulate(state, params, n=10_000, seed=1)
    print(f"  simulated 10,000 futures from lap {lap} in {time.perf_counter() - t:.2f}s")
    order = running_order(race, lap)
    final = race.results.set_index("driver")["position"]
    print(f"\n  {'now':>3} {'driver':10} {'win':>6} {'podium':>7} {'points':>7}  actual")
    for i in sorted(range(len(state.drivers)), key=lambda i: order.get(state.drivers[i], 99))[:12]:
        d = state.drivers[i]
        act = final.get(d)
        print(f"  {int(order.get(d, 0)):>3} {d[:10]:10} {f.win()[i]:6.1%} {f.top(3)[i]:7.1%} {f.top(10)[i]:7.1%}  {'P' + str(int(act)) if pd.notna(act) else 'DNF'}")
    fav = state.drivers[int(f.win().argmax())]
    print(f"\n  what changes {fav}'s race:")
    for s in swings(f)[fav]:
        print(f"    {s.event:45s} p={s.p_event:5.1%}  win {s.p_if:5.1%} if it happens vs {s.p_if_not:5.1%} if not")
    print("\n  storylines:")
    for s in storylines(f):
        print(f"    {s['probability']:5.1%}  {s['text']}")
    if lap < race.total_laps - 6:
        print(f"\n  pit options for {fav}:")
        for o in pit_options(state, params, fav, n=3000):
            print(f"    {o['option']:22s} win {o['win']:5.1%}  podium {o['podium']:5.1%}  expected P{o['expected_position']:.1f}")


if __name__ == "__main__":
    main(int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]) if len(sys.argv) > 3 else 0.5)

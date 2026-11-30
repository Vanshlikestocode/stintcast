"""Turn thousands of simulated futures into answers people ask during a race.

- swings(): for each driver, which uncertain events move their chances most
- storylines(): the most likely ways the race plays out, with probabilities
- pit_options(): pit now vs. in a few laps vs. stay out, for one driver
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass

import numpy as np

from .sim import Futures, Params, RaceState, simulate

MIN_SHARE = 0.03  # ignore conditions that occur in fewer than 3% of futures (too noisy to report)


@dataclass
class Swing:
    driver: str
    event: str
    p_event: float
    p_if: float  # chance of the outcome if the event happens
    p_if_not: float

    @property
    def effect(self) -> float:
        return self.p_if - self.p_if_not


def _conditions(f: Futures, window: int = 10) -> dict[str, np.ndarray]:
    """Boolean masks (N,) for events a viewer understands."""
    end = f.start_lap + window
    c = {
        f"safety car or VSC in the next {window} laps": (f.first_neutral_lap > f.start_lap) & (f.first_neutral_lap <= end),
        "a full safety car at any point": f.first_sc_lap > 0,
        "rain": f.rain_lap > 0,
    }
    for i, d in enumerate(f.drivers):
        c[f"{d} retires"] = f.dnf[:, i]
    return c


def swings(f: Futures, outcome: str = "win", top: int = 4) -> dict[str, list[Swing]]:
    """Per driver, the events with the largest effect on `outcome` (win | podium | points)."""
    k = {"win": 1, "podium": 3, "points": 10}[outcome]
    hit = f.finish <= k
    conds = _conditions(f)
    out = {}
    for i, d in enumerate(f.drivers):
        if hit[:, i].mean() < 0.005 and not f.dnf[:, i].all():
            continue
        found = []
        for name, m in conds.items():
            share = m.mean()
            if name == f"{d} retires" or not (MIN_SHARE <= share <= 1 - MIN_SHARE):
                continue
            found.append(Swing(d, name, float(share), float(hit[m, i].mean()), float(hit[~m, i].mean())))
        out[d] = sorted(found, key=lambda s: -abs(s.effect) * min(s.p_event, 1 - s.p_event) ** 0.5)[:top]
    return out


def storylines(f: Futures, top: int = 5) -> list[dict]:
    """Group futures by who wins and whether a safety car / rain happened."""
    winner = np.argmax(f.finish == 1, axis=1)
    sc = f.first_neutral_lap > 0
    rain = f.rain_lap > 0
    stops = (f.pit_laps[np.arange(len(winner)), winner] > 0).sum(1)
    keys = Counter(zip(winner.tolist(), sc.tolist(), rain.tolist(), stops.tolist(), strict=False))
    n = len(winner)
    out = []
    for (w, s, r, st), cnt in keys.most_common(top):
        out.append(
            {
                "probability": cnt / n,
                "winner": f.drivers[w],
                "safety_car": bool(s),
                "rain": bool(r),
                "winner_stops_from_now": int(st),
                "text": f"{f.drivers[w]} wins"
                + (", after a safety car or VSC" if s else ", no neutralisation")
                + (", in the rain" if r else "")
                + (f", stopping {st} more time{'s' if st != 1 else ''}" if st else ", no further stops"),
            }
        )
    return out


def pit_options(state: RaceState, p: Params, driver: str, offsets=(1, 2, 5), n: int = 4000, seed: int = 11) -> list[dict]:
    """Compare pitting in 1, 2, 5 laps with letting the usual behaviour decide (same random futures)."""
    i = state.drivers.index(driver)
    options = [("Team's usual call", None)] + [(f"Pit on lap {state.lap + o}", state.lap + o) for o in offsets if state.lap + o < state.total_laps]
    out = []
    for label, at in options:
        f = simulate(state, p, n=n, seed=seed, force={"pit": {i: at}} if at else None)
        pos = f.finish[:, i]
        out.append(
            {
                "option": label,
                "expected_position": float(pos[~f.dnf[:, i]].mean()) if (~f.dnf[:, i]).any() else None,
                "win": float((pos == 1).mean()),
                "podium": float((pos <= 3).mean()),
                "points": float((pos <= 10).mean()),
                "distribution": np.bincount(pos, minlength=len(state.drivers) + 1)[1:].tolist(),
            }
        )
    return out

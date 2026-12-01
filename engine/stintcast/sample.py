"""Files for "Bring your race" (web /teams): a sample timing CSV cut from a real race, and circuit-neutral defaults.

  python -m stintcast.sample        # writes web/public/byor/sample.csv and defaults.json
"""

from __future__ import annotations

import json

import numpy as np

from .backtest import load_facts
from .data import all_races, build_race
from .fit import CIDX, Knowledge, circuit_params
from .forecast import WEB
from .sim import RaceState, to_json

LETTER = {"SOFT": "S", "MEDIUM": "M", "HARD": "H", "INTERMEDIATE": "I", "WET": "W"}


def sample(year: int = 2026, rnd: int = 9, upto: int = 30) -> str:
    """British GP 2026: no missing or mislabelled laps in the source, so running totals reproduce the order on track."""
    race = build_race(year, rnd)
    laps = race.laps.sort_values(["driver", "lap"])
    assert laps["lap_time"][laps["lap"] <= upto].notna().all(), "sample race must have every lap time"
    res = race.results.set_index("driver")
    rows = ["driver,team,lap,lap_time,position,compound,pit"]
    for _, r in laps[laps["lap"] <= upto].iterrows():
        if np.isnan(r["lap_time"]):
            continue
        rows.append(f"{res.loc[r['driver'], 'code']},{res.loc[r['driver'], 'team']},{int(r['lap'])},{r['lap_time']:.3f},"
                    f"{int(r['position'])},{LETTER.get(str(r['compound']), '')},{int(bool(r['pit_in']))}")
    return "\n".join(rows) + "\n"


def defaults() -> dict:
    """Simulator parameters with no circuit history: league-wide rates learned from every race so far."""
    races = sorted(all_races(), key=lambda r: r.date)
    k = Knowledge.from_history(list(load_facts(races).values()))
    p = circuit_params("__any__", ["__any__"], k, [90.0], [0.1], [0.6])
    s = RaceState(["x"], 0, 50, np.zeros(1), np.full(1, CIDX["MEDIUM"]), np.zeros(1), np.zeros(1, int), np.zeros((1, 5), bool), np.ones(1, bool))
    return to_json(s, p)["params"]


def main():
    out = WEB / "byor"
    out.mkdir(exist_ok=True)
    (out / "sample.csv").write_text(sample())
    (out / "defaults.json").write_text(json.dumps(defaults(), indent=1, allow_nan=False))
    print("wrote", out)


if __name__ == "__main__":
    main()

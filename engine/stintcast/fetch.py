"""Polite, resumable download of race history from two free public APIs.

Jolpica (Ergast successor, api.jolpi.ca): schedule, results (with retirement reasons), pit stops,
and lap-by-lap timings. Limits: 4 req/s burst, 500 req/hour sustained, 100 rows per page.
OpenF1 (api.openf1.org, free historical data from 2023): race control (flags, safety cars,
incidents), tyre stints, weather, pit lane times and laps.

Every response is cached as JSON under CACHE; a rerun skips what is already on disk, so the job can
be stopped and resumed. Run:  python -m stintcast.fetch [--phase core|laps|openf1|all]
"""

from __future__ import annotations

import argparse
import json
import math
import os
import time
from datetime import UTC, date, datetime
from pathlib import Path

import requests

CACHE = Path(os.environ.get("STINTCAST_CACHE", Path.home() / "Library/Caches/stintcast")) / "raw"
JOLPICA = "https://api.jolpi.ca/ergast/f1"
OPENF1 = "https://api.openf1.org/v1"
SEASONS = range(2019, 2027)
OPENF1_SEASONS = range(2023, 2027)
OPENF1_ENDPOINTS = ("race_control", "stints", "weather", "pit", "laps")
PAGE = 100
UA = {"User-Agent": "stintcast-research/0.1 (race strategy research; cached, rate-limited)"}


class Polite:
    """Spaces requests at least `gap` seconds apart and backs off on 429/5xx."""

    def __init__(self, gap: float):
        self.gap, self.last, self.count = gap, 0.0, 0
        self.s = requests.Session()
        self.s.headers.update(UA)

    def get(self, url: str) -> dict | list:
        for attempt in range(6):
            wait = self.gap - (time.monotonic() - self.last)
            if wait > 0:
                time.sleep(wait)
            self.last = time.monotonic()
            try:
                r = self.s.get(url, timeout=40)
            except requests.RequestException as e:
                log(f"  network error ({e.__class__.__name__}), retry {attempt + 1}")
                time.sleep(15 * (attempt + 1))
                continue
            self.count += 1
            if r.status_code == 200:
                return r.json()
            if r.status_code in (429, 500, 502, 503, 504):
                pause = float(r.headers.get("Retry-After", 0) or 0) or 60 * (attempt + 1)
                log(f"  HTTP {r.status_code} on {url}, sleeping {pause:.0f}s")
                time.sleep(pause)
                continue
            if r.status_code == 404:
                return {"_missing": True}
            r.raise_for_status()
        raise RuntimeError(f"gave up on {url}")


def pages(total: int, limit: int = PAGE) -> list[int]:
    """Offsets needed to read `total` rows `limit` at a time."""
    return [i * limit for i in range(math.ceil(max(total, 0) / limit))]


def log(msg: str) -> None:
    line = f"{datetime.now():%H:%M:%S} {msg}"
    print(line, flush=True)
    with open(CACHE / "fetch.log", "a") as f:
        f.write(line + "\n")


def cached(path: Path, fetch, *args) -> dict | list:
    """Return the JSON at `path`, or call fetch(*args), store it atomically and return it."""
    if path.exists():
        return json.loads(path.read_text())
    data = fetch(*args)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data))
    tmp.replace(path)  # atomic: a killed run never leaves half a file
    return data


def jolpica_paged(api: Polite, url: str, table: str, key: str) -> dict:
    """All rows of a paged Jolpica endpoint, merged into one MRData-like dict."""
    first = api.get(f"{url}?limit={PAGE}&offset=0")
    if first.get("_missing"):
        return first
    total = int(first["MRData"]["total"])
    races = first["MRData"][table]["Races"]
    for off in pages(total)[1:]:
        more = api.get(f"{url}?limit={PAGE}&offset={off}")["MRData"][table]["Races"]
        if races and more:  # one race per URL here: append its rows
            races[0][key].extend(more[0][key])
    return {"total": total, "Races": races}


def finished_rounds(api: Polite, year: int) -> list[dict]:
    sched = cached(CACHE / f"jolpica/{year}/schedule.json", api.get, f"{JOLPICA}/{year}.json?limit=100")
    today = date.today().isoformat()
    return [r for r in sched["MRData"]["RaceTable"]["Races"] if r["date"] < today]


def phase_core(api: Polite) -> None:
    for year in sorted(SEASONS, reverse=True):  # newest first: the backtest needs 2023+ soonest
        for r in finished_rounds(api, year):
            base, rnd = CACHE / f"jolpica/{year}/{int(r['round']):02d}", r["round"]
            cached(base / "results.json", api.get, f"{JOLPICA}/{year}/{rnd}/results.json?limit=100")
            cached(base / "pitstops.json", jolpica_paged, api, f"{JOLPICA}/{year}/{rnd}/pitstops.json", "RaceTable", "PitStops")
        log(f"core {year} done ({api.count} requests so far)")


def phase_laps(api: Polite, years=range(2019, 2023)) -> None:
    for year in years:
        for r in finished_rounds(api, year):
            base, rnd = CACHE / f"jolpica/{year}/{int(r['round']):02d}", r["round"]
            cached(base / "laps.json", jolpica_paged, api, f"{JOLPICA}/{year}/{rnd}/laps.json", "RaceTable", "Laps")
            log(f"laps {year} R{rnd} {r['raceName']} ({api.count} requests so far)")


def phase_openf1(api: Polite) -> None:
    now = datetime.now(UTC).isoformat()
    for year in OPENF1_SEASONS:
        sessions = cached(CACHE / f"openf1/{year}/sessions.json", api.get, f"{OPENF1}/sessions?year={year}&session_name=Race")
        for s in sessions:
            if s.get("date_end", "9") > now:
                continue  # not run yet: never cache an empty future race
            base = CACHE / f"openf1/{year}/{s['session_key']}"
            cached(base / "session.json", dict, s)
            for ep in OPENF1_ENDPOINTS:
                cached(base / f"{ep}.json", api.get, f"{OPENF1}/{ep}?session_key={s['session_key']}")
            log(f"openf1 {year} {s.get('country_name')} {s.get('location')} ({api.count} requests so far)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--phase", choices=["core", "laps", "openf1", "all"], default="all")
    a = ap.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    jolpica, openf1 = Polite(gap=7.3), Polite(gap=2.1)  # 7.3 s -> ~490 req/hour, under Jolpica's 500
    if a.phase in ("openf1", "all"):
        phase_openf1(openf1)
    if a.phase in ("core", "all"):
        phase_core(jolpica)
    if a.phase in ("laps", "all"):
        phase_laps(jolpica)
    log(f"finished phase={a.phase}: jolpica {jolpica.count} requests, openf1 {openf1.count} requests")


if __name__ == "__main__":
    main()

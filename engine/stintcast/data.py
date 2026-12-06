"""Turn the cached API responses into tidy, lap-by-lap race tables.

One `Race` per Grand Prix with:
  laps     driver, lap, position, lap_time (s), compound, tyre_age, pit_in, pit_out,
           neutralised (SC/VSC/red), wet, clean (usable for pace modelling)
  results  driver, team, grid, finish position (None if not classified), laps completed, status
  pits     driver, lap, pit-lane duration (s)
  track    per lap: "green" | "sc" | "vsc" | "red"
2019-2022 come from Jolpica only (no compounds; safety cars inferred from lap times).
2023 onward add OpenF1: lap times, tyre stints, race-control flags and rainfall.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

from .fetch import CACHE

NEUTRAL_SLOWDOWN = 1.25
DIRTY_AIR_GAP = 1.5  # seconds behind the car ahead below which a lap doesn't show true pace  # a lap where most of the field is this much slower than its median is neutralised


@dataclass
class Race:
    year: int
    round: int
    name: str
    circuit: str
    date: str
    total_laps: int
    results: pd.DataFrame
    laps: pd.DataFrame
    pits: pd.DataFrame
    track: pd.Series  # index lap -> status
    source: str = "jolpica"
    meta: dict = field(default_factory=dict)

    @property
    def key(self) -> str:
        return f"{self.year}-{self.round:02d}"


def _load(p: Path):
    return json.loads(p.read_text()) if p.exists() else None


def _missing(x) -> bool:
    return x is None or (isinstance(x, dict) and x.get("_missing"))


def parse_laptime(t: str | None) -> float | None:
    """'1:32.123' or '92.123' -> seconds."""
    if not t:
        return None
    m = re.fullmatch(r"(?:(\d+):)?(\d+(?:\.\d+)?)", t.strip())
    if not m:
        return None
    return int(m.group(1) or 0) * 60 + float(m.group(2))


def classify_status(status: str) -> str:
    """Jolpica status text -> finished | lapped | accident | mechanical | other."""
    s = status.lower()
    if s == "finished":
        return "finished"
    if s.startswith("+") or "lap" in s:
        return "lapped"
    if any(k in s for k in ("accident", "collision", "spun off", "damage", "puncture", "debris")):
        return "accident"
    if any(
        k in s
        for k in ("engine", "gearbox", "hydraulic", "power", "brake", "electr", "oil", "water", "suspension", "transmission",
                  "clutch", "fuel", "turbo", "mgu", "energy", "battery", "overheat", "exhaust", "wheel", "driveshaft", "cooling",
                  "radiator", "steering", "mechanical", "technical", "vibration", "throttle", "ers", "pressure", "leak")
    ):
        return "mechanical"
    return "other"  # retired (unspecified), disqualified, withdrew, did not start ...


def results_table(raw: dict) -> tuple[dict, pd.DataFrame]:
    race = raw["MRData"]["RaceTable"]["Races"][0]
    rows = []
    for r in race["Results"]:
        status = r.get("status", "")
        cls = classify_status(status)
        rows.append(
            {
                "driver": r["Driver"]["driverId"],
                "code": r["Driver"].get("code") or r["Driver"]["driverId"][:3].upper(),
                "number": int(r["number"]),
                "team": r["Constructor"]["constructorId"],
                "grid": int(r["grid"]) or None,  # 0 = pit-lane start
                "position": int(r["position"]) if r["positionText"].isdigit() else None,
                "laps_done": int(r["laps"]),
                "status": status,
                "outcome": cls,
            }
        )
    info = {
        "name": race["raceName"],
        "circuit": race["Circuit"]["circuitId"],
        "date": race["date"],
        "lat": float(race["Circuit"]["Location"]["lat"]),
        "lon": float(race["Circuit"]["Location"]["long"]),
    }
    return info, pd.DataFrame(rows)


def jolpica_laps(raw: dict) -> pd.DataFrame:
    rows = []
    for lap in raw["Races"][0]["Laps"] if raw.get("Races") else []:
        for t in lap["Timings"]:
            rows.append({"driver": t["driverId"], "lap": int(lap["number"]), "position": int(t["position"]), "lap_time": parse_laptime(t["time"])})
    # paged responses can split one lap across two pages; rows stay unique per (driver, lap)
    return pd.DataFrame(rows).drop_duplicates(["driver", "lap"]) if rows else pd.DataFrame(columns=["driver", "lap", "position", "lap_time"])


def jolpica_pits(raw: dict | None) -> pd.DataFrame:
    if _missing(raw) or not raw.get("Races"):
        return pd.DataFrame(columns=["driver", "lap", "stop", "duration"])
    rows = [
        {"driver": p["driverId"], "lap": int(p["lap"]), "stop": int(p["stop"]), "duration": parse_laptime(p.get("duration"))}
        for p in raw["Races"][0]["PitStops"]
    ]
    return pd.DataFrame(rows).drop_duplicates(["driver", "stop"])


def openf1_laps(raw: list, num_to_driver: dict[int, str]) -> pd.DataFrame:
    """Lap times from OpenF1, with running position derived from when each lap was completed."""
    rows = []
    for x in raw:
        d = num_to_driver.get(x["driver_number"])
        if d is None or x.get("date_start") is None:
            continue
        start = datetime.fromisoformat(x["date_start"]).timestamp()
        rows.append({"driver": d, "lap": x["lap_number"], "lap_time": x.get("lap_duration"), "start": start, "pit_out": bool(x.get("is_pit_out_lap"))})
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    df = df.sort_values(["driver", "lap"])
    # a lap ends when the next one starts; the final lap ends at start + duration
    df["end"] = df.groupby("driver")["start"].shift(-1)
    df["end"] = df["end"].fillna(df["start"] + df["lap_time"])
    df["lap_time"] = df["lap_time"].fillna(df["end"] - df["start"])
    df["position"] = df.groupby("lap")["end"].rank(method="first").astype("Int64")
    return df.drop(columns=["start"])  # "end": when the car crossed the line (absolute seconds)


def feed_broken(laps: pd.DataFrame) -> bool:
    """The timing feed lost count of the laps: several cars with a lap no car could drive (seen at Abu Dhabi 2026)."""
    return not laps.empty and laps.loc[(laps["lap"] > 1) & (laps["lap_time"] < 30), "driver"].nunique() >= 5


def stints_to_compounds(raw: list | None, num_to_driver: dict[int, str]) -> pd.DataFrame:
    if _missing(raw):
        return pd.DataFrame(columns=["driver", "lap", "compound", "tyre_age"])
    rows = []
    for s in raw:
        d = num_to_driver.get(s["driver_number"])
        if d is None or s.get("lap_start") is None or s.get("lap_end") is None:
            continue
        age0 = s.get("tyre_age_at_start") or 0
        for lap in range(s["lap_start"], s["lap_end"] + 1):
            rows.append({"driver": d, "lap": lap, "compound": (s.get("compound") or "UNKNOWN").upper(), "tyre_age": age0 + lap - s["lap_start"]})
    return pd.DataFrame(rows).drop_duplicates(["driver", "lap"], keep="last")


def track_from_race_control(raw: list | None, total_laps: int) -> pd.Series:
    """Per-lap neutralisation from race-control messages (SC, VSC, red flag)."""
    status = pd.Series("green", index=range(1, total_laps + 1), dtype=object)
    if _missing(raw):
        return status
    state, since = "green", 1
    for m in sorted(raw, key=lambda r: r["date"]):
        msg, lap = (m.get("message") or "").upper(), m.get("lap_number") or since
        new = None
        if m.get("category") == "SafetyCar":
            if "VIRTUAL" in msg or "VSC" in msg:  # 2026 messages abbreviate: "VSC DEPLOYED"
                new = "vsc" if "DEPLOYED" in msg else ("green" if "ENDING" in msg or "ENDED" in msg else None)
            elif "DEPLOYED" in msg:
                new = "sc"
            elif "IN THIS LAP" in msg or "ENDING" in msg:
                new = "green"
        elif m.get("flag") == "RED":
            new = "red"
        elif state == "red" and ("RESUME" in msg or m.get("flag") == "GREEN"):
            new = "green"
        elif state != "green" and lap > 1 and (
            "STANDING START" in msg or "ROLLING START" in msg or "RACE WILL RESUME" in msg or m.get("category") == "SessionStatus"
        ):
            new = "green"  # restart after a stoppage: no "safety car in this lap" message is sent
        if new is not None and new != state:
            if state != "green":
                status.loc[since:lap] = state
            state, since = new, lap
    if state != "green":
        status.loc[since:] = state
    return status


def corroborate(track: pd.Series, laps: pd.DataFrame, slow: float = 1.10) -> pd.Series:
    """Keep a race-control neutralisation only where the lap times agree (the field really was slow).

    The first lap of each period is kept regardless: a safety car called mid-lap barely slows that lap.
    """
    if laps.empty:
        return track
    field = laps.dropna(subset=["lap_time"]).groupby("lap")["lap_time"].median()
    norm = float(field.median())
    out = track.copy()
    for lap, s in track.items():
        if s != "green" and track.get(lap - 1, "green") == s and field.get(lap, norm) < norm * slow:
            out.loc[lap] = "green"
    return out


def track_from_laptimes(laps: pd.DataFrame, total_laps: int) -> pd.Series:
    """Infer neutralised laps when no race-control feed exists: most of the field is far off its median pace."""
    status = pd.Series("green", index=range(1, total_laps + 1), dtype=object)
    if laps.empty:
        return status
    ok = laps.dropna(subset=["lap_time"])
    med = ok.groupby("driver")["lap_time"].transform("median")
    slow = (ok["lap_time"] / med > NEUTRAL_SLOWDOWN).groupby(ok["lap"]).mean()
    for lap, frac in slow.items():
        if lap > 1 and frac > 0.7 and lap in status.index:
            status.loc[lap] = "sc"
    return status


def build_race(year: int, rnd: int) -> Race | None:
    base = CACHE / f"jolpica/{year}/{rnd:02d}"
    res_raw = _load(base / "results.json")
    if _missing(res_raw) or not res_raw["MRData"]["RaceTable"]["Races"]:
        return None
    info, results = results_table(res_raw)
    num_to_driver = dict(zip(results["number"], results["driver"], strict=False))
    pits = jolpica_pits(_load(base / "pitstops.json"))

    source, meta = "jolpica", {"lat": info["lat"], "lon": info["lon"]}
    of1 = _openf1_session(year, info["date"])
    if of1 is not None:
        laps = openf1_laps(_load(of1 / "laps.json") or [], num_to_driver)
        source = "openf1"
        backup = _load(base / "laps.json")
        if feed_broken(laps) and not _missing(backup):
            laps = jolpica_laps(backup)
    else:
        raw_laps = _load(base / "laps.json")
        laps = jolpica_laps(raw_laps) if not _missing(raw_laps) else pd.DataFrame()
    if laps.empty:
        return None
    total = int(results["laps_done"].max())
    laps = laps[laps["lap"] <= total].copy()

    if of1 is not None:
        track = corroborate(track_from_race_control(_load(of1 / "race_control.json"), total), laps)
        laps = laps.merge(stints_to_compounds(_load(of1 / "stints.json"), num_to_driver), on=["driver", "lap"], how="left")
        meta["rain_minutes"] = sum(1 for w in (_load(of1 / "weather.json") or []) if isinstance(w, dict) and w.get("rainfall"))
    else:
        track = track_from_laptimes(laps, total)
        laps["compound"], laps["tyre_age"] = None, np.nan

    pit_laps = set(zip(pits["driver"], pits["lap"], strict=False))
    laps["pit_in"] = [(d, lap) in pit_laps for d, lap in zip(laps["driver"], laps["lap"], strict=False)]
    after_stop = pd.Series([(d, lap - 1) in pit_laps for d, lap in zip(laps["driver"], laps["lap"], strict=False)], index=laps.index)
    laps["pit_out"] = after_stop | (laps["pit_out"].fillna(False).astype(bool) if "pit_out" in laps else False)
    laps["neutralised"] = laps["lap"].map(track).ne("green")
    laps["wet"] = laps["compound"].isin(["INTERMEDIATE", "WET"]) if of1 is not None else False
    # gap to the car ahead at the end of the previous lap: within 1.5 s a car is in dirty air or fighting
    laps = laps.sort_values(["driver", "lap"])
    laps["cum"] = laps.groupby("driver")["lap_time"].cumsum()
    ordered = laps.sort_values(["lap", "cum"])
    ordered["gap_ahead"] = ordered.groupby("lap")["cum"].diff()
    laps = laps.join(ordered["gap_ahead"])
    laps["gap_ahead_prev"] = laps.groupby("driver")["gap_ahead"].shift(1)
    free_air = laps["gap_ahead_prev"].isna() | (laps["gap_ahead_prev"] > DIRTY_AIR_GAP)
    med = laps.groupby("driver")["lap_time"].transform("median")
    laps["clean"] = (
        laps["lap_time"].notna() & (laps["lap"] > 1) & ~laps["pit_in"] & ~laps["pit_out"] & ~laps["neutralised"] & (laps["lap_time"] < med * 1.08)
    )
    laps["free_air"] = laps["clean"] & free_air
    laps = laps.drop(columns=["cum", "gap_ahead_prev"])
    return Race(year, rnd, info["name"], info["circuit"], info["date"], total, results, laps.reset_index(drop=True), pits, track, source, meta)


def _openf1_session(year: int, date: str) -> Path | None:
    """The cached OpenF1 race session held on this date, if any."""
    sessions = _load(CACHE / f"openf1/{year}/sessions.json")
    if _missing(sessions):
        return None
    # OpenF1 dates are UTC: a night race (Las Vegas) can start the next calendar day
    target = datetime.fromisoformat(date).date()
    best = min(sessions, key=lambda s: abs((datetime.fromisoformat(s["date_start"]).date() - target).days), default=None)
    if best is None or abs((datetime.fromisoformat(best["date_start"]).date() - target).days) > 1:
        return None
    d = CACHE / f"openf1/{year}/{best['session_key']}"
    return d if (d / "laps.json").exists() else None


def all_races(years=range(2019, 2027)) -> list[Race]:
    out = []
    for year in years:
        for p in sorted((CACHE / f"jolpica/{year}").glob("[0-9][0-9]")):
            r = build_race(year, int(p.name))
            if r is not None:
                out.append(r)
    return out

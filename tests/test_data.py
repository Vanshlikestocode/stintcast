import pandas as pd
import pytest
from stintcast.data import classify_status, corroborate, openf1_laps, parse_laptime, track_from_laptimes, track_from_race_control


def test_parse_laptime():
    assert parse_laptime("1:32.123") == pytest.approx(92.123)
    assert parse_laptime("58.5") == 58.5
    assert parse_laptime("") is None and parse_laptime(None) is None and parse_laptime("DNF") is None


def test_classify_status():
    assert classify_status("Finished") == "finished"
    assert classify_status("+1 Lap") == "lapped" and classify_status("Lapped") == "lapped"
    assert classify_status("Collision damage") == "accident"
    assert classify_status("Power Unit") == "mechanical" and classify_status("Hydraulics") == "mechanical"
    assert classify_status("Retired") == "other" and classify_status("Disqualified") == "other"


def rc(date, lap, category, message, flag=None):
    return {"date": f"2024-01-01T14:{date:02d}:00+00:00", "lap_number": lap, "category": category, "message": message, "flag": flag}


def test_race_control_windows():
    msgs = [
        rc(1, 5, "SafetyCar", "SAFETY CAR DEPLOYED"),
        rc(2, 8, "SafetyCar", "SAFETY CAR IN THIS LAP"),
        rc(3, 20, "SafetyCar", "VIRTUAL SAFETY CAR DEPLOYED"),
        rc(4, 21, "SafetyCar", "VIRTUAL SAFETY CAR ENDING"),
        rc(5, 40, "Flag", "RED FLAG", flag="RED"),
        rc(6, 41, "Flag", "TRACK CLEAR", flag="GREEN"),
    ]
    msgs.append(rc(7, 45, "SafetyCar", "VSC DEPLOYED"))  # 2026 wording
    msgs.append(rc(8, 46, "SafetyCar", "VSC ENDING"))
    t = track_from_race_control(msgs, 50)
    assert t.loc[45] == "vsc" and t.loc[47] == "green"
    assert list(t.loc[4:9]) == ["green", "sc", "sc", "sc", "sc", "green"]
    assert list(t.loc[19:22]) == ["green", "vsc", "vsc", "green"]
    assert t.loc[40] == "red" and t.loc[42] == "green"
    assert (t.loc[[1, 2, 30, 50]] == "green").all()


def test_safety_car_inferred_from_slow_field():
    rows = []
    for d in range(10):
        for lap in range(1, 21):
            rows.append({"driver": f"d{d}", "lap": lap, "lap_time": 130.0 if lap in (10, 11) else 90.0 + d * 0.1})
    t = track_from_laptimes(pd.DataFrame(rows), 20)
    assert list(t[t == "sc"].index) == [10, 11]


def test_openf1_positions_follow_lap_completion():
    # A completes lap 1 first (lap 2 starts at 90.0 s vs 90.5 s); B is faster on lap 2 and leads after it.
    raw = [
        {"driver_number": 1, "lap_number": 1, "date_start": "2024-01-01T14:00:00+00:00", "lap_duration": 90.0, "is_pit_out_lap": False},
        {"driver_number": 1, "lap_number": 2, "date_start": "2024-01-01T14:01:30+00:00", "lap_duration": 92.0, "is_pit_out_lap": False},
        {"driver_number": 2, "lap_number": 1, "date_start": "2024-01-01T14:00:01+00:00", "lap_duration": 89.5, "is_pit_out_lap": False},
        {"driver_number": 2, "lap_number": 2, "date_start": "2024-01-01T14:01:30.500000+00:00", "lap_duration": 90.0, "is_pit_out_lap": True},
    ]
    df = openf1_laps(raw, {1: "a", 2: "b"}).set_index(["driver", "lap"])
    assert df.loc[("a", 1), "position"] == 1 and df.loc[("b", 1), "position"] == 2
    assert df.loc[("b", 2), "position"] == 1 and df.loc[("a", 2), "position"] == 2  # 180.5 s vs 182.0 s
    assert bool(df.loc[("b", 2), "pit_out"])


def test_restart_after_stoppage_ends_the_neutralisation():
    msgs = [rc(1, 3, "SafetyCar", "SAFETY CAR DEPLOYED"), rc(2, 4, "Other", "RACE WILL RESUME AT 15:39"), rc(3, 4, "Other", "STANDING START")]
    t = track_from_race_control(msgs, 30)
    assert t.loc[3] == "sc" and (t.loc[5:] == "green").all()


def test_neutralisation_needs_slow_laps_to_stick():
    track = pd.Series("green", index=range(1, 21), dtype=object)
    track.loc[5:15] = "sc"  # race control says 11 laps, but only laps 5-7 were actually slow
    rows = [{"driver": f"d{d}", "lap": lap, "lap_time": 130.0 if lap in (6, 7) else 90.0} for d in range(5) for lap in range(1, 21)]
    t = corroborate(track, pd.DataFrame(rows))
    assert list(t[t == "sc"].index) == [5, 6, 7]

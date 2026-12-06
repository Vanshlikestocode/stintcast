import pandas as pd
from stintcast.data import feed_broken


def laps(bad_cars, bad_lap=20):
    return pd.DataFrame([{"driver": f"d{d}", "lap": n, "lap_time": 0.0 if d < bad_cars and n == bad_lap else 90.0} for d in range(20) for n in range(1, 30)])


def test_phantom_laps_across_the_field_mean_a_broken_feed():
    assert feed_broken(laps(20))


def test_one_odd_lap_or_a_short_lap_one_does_not():
    assert not feed_broken(laps(1)) and not feed_broken(laps(20, bad_lap=1)) and not feed_broken(laps(0))

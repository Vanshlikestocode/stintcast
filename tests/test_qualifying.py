import numpy as np
from stintcast import forecast as F


class Form:
    """Stand-in for Knowledge: driver i is i * 0.1 s slower than driver 0, with plenty of evidence."""

    def form(self, drivers, teams):
        return np.arange(len(drivers)) * 0.1, np.full(len(drivers), 10.0)


def run(ahead=0, n=20_000):
    d = [f"d{i}" for i in range(22)]
    return F.qualifying(d, d, Form(), n=n, ahead=ahead)


def test_rows_are_full_rankings():
    q = run()
    assert np.allclose(q.sum(1), 1) and np.allclose(q.sum(0), 1)


def test_faster_driver_qualifies_higher():
    exp = (run() * np.arange(1, 23)).sum(1)
    assert np.all(np.diff(exp) > 0)


def test_knockout_zones_follow_field_size():
    assert F.q2_size(22) == 16 and F.q2_size(20) == 15
    e = F.quali_events(run())
    assert e["pole"][0] > e["pole"][-1] and e["q1out"][-1] > 0.9 and e["q3"][0] > 0.9


def test_races_ahead_make_it_more_open():
    near, far = run(0), run(20)
    assert far[0, 0] < near[0, 0]  # the favourite's pole chance shrinks
    assert far[-1, :10].sum() > near[-1, :10].sum()  # the slowest car gets a real chance of Q3

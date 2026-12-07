import numpy as np
import pandas as pd
from stintcast.backtest import Blend, _bin


def synthetic(n=4000, seed=0):
    """The engine carries the signal; history is noise. The blend should learn to lean on the engine."""
    rng = np.random.default_rng(seed)
    truth = rng.uniform(0.02, 0.9, n)
    y = (rng.random(n) < truth).astype(int)
    rows = []
    for e in ("win", "podium", "points"):
        rows.append(pd.DataFrame({"event": e, "checkpoint": rng.choice([0, 0.25, 0.5, 0.75], n), "engine": truth, "history": rng.uniform(0.02, 0.9, n), "y": y}))
    return pd.concat(rows)


def test_blend_learns_which_input_is_informative():
    b = Blend(synthetic())
    c = b.coef["win"]
    assert c[1] + 0.5 * c[3] > 0.5  # engine weight (at mid-race) is large
    assert abs(c[2] + 0.5 * c[4]) < 0.2  # noise input gets little weight


def test_blend_keeps_expected_count_of_finishers():
    b = Blend(synthetic())
    eng = np.linspace(0.01, 0.6, 20)
    hist = np.full(20, 0.15)
    for e, k in (("win", 1), ("podium", 3), ("points", 10)):
        p = b.predict(0.5, e, eng * k / eng.sum(), hist)  # simulated chances always add up to k
        assert abs(p.sum() - k) < 1e-6 and (p >= 0).all() and (p <= 1).all()


def test_long_shots_are_not_ruled_out():
    """Abu Dhabi 2026: the simulation said 4%, history 0.05%, and adding their log-odds published 0.01%. He won."""
    b = Blend(synthetic())
    b.coef["win"] = np.array([0.0, 1.0, 1.0, 0.0, 0.0])  # both inputs trusted in full: the same evidence twice
    eng = np.array([0.60, 0.30, 0.0425] + [0.0575 / 17] * 17)
    p = b.predict(0.75, "win", eng, np.array([0.70, 0.20, 0.0005] + [0.0005] * 17))
    assert p[2] > 0.005 and p[0] > p[1] > p[2]


def test_history_bins_hit_checkpoints():
    assert [_bin(x) for x in (0.0, 0.25, 0.5, 0.75, 0.99)] == [0.0, 0.25, 0.5, 0.75, 0.95]

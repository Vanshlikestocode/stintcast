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
        p = b.predict(0.5, e, eng, hist)
        assert abs(p.sum() - k) < 0.2 and (p >= 0).all() and (p <= 1).all()


def test_history_bins_hit_checkpoints():
    assert [_bin(x) for x in (0.0, 0.25, 0.5, 0.75, 0.99)] == [0.0, 0.25, 0.5, 0.75, 0.95]

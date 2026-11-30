import numpy as np
from stintcast.explain import pit_options, storylines, swings
from stintcast.sim import simulate

from tests.test_sim import calm, state


def chase(sc_rate=0.03):
    """Leader 20 s up the road; the car behind is 0.5 s/lap faster - only a safety car brings him close."""
    s = state(d=2, gaps=[0.0, 20.0], lap=10, total=40)
    p = calm(d=2, pace=[90.0, 89.5], overtake_d0=0.0, background_vsc=0.0, background_sc=sc_rate, sc_laps=(3.0, 0.5))
    return s, p


def test_safety_car_is_the_chasers_main_hope():
    s, p = chase()
    f = simulate(s, p, n=4000, seed=3)
    top = swings(f)["d1"][0]
    assert "safety car" in top.event
    assert top.p_if > top.p_if_not + 0.2


def test_storylines_are_probabilities_of_distinct_outcomes():
    s, p = chase()
    f = simulate(s, p, n=4000, seed=3)
    st = storylines(f)
    assert 0 < sum(x["probability"] for x in st) <= 1 + 1e-9
    assert st[0]["probability"] >= st[-1]["probability"]
    assert st[0]["winner"] == ("d0" if f.win()[0] > 0.5 else "d1")


def test_pit_options_compare_the_same_futures():
    s = state(d=3, used_two=False, lap=20, total=40)
    p = calm(d=3, pit_logit=(-6.0, 5.0, 2.0, 1.5))
    rows = pit_options(s, p, "d1", offsets=(1, 5), n=500)
    assert [r["option"] for r in rows] == ["Team's usual call", "Pit on lap 21", "Pit on lap 25"]
    for r in rows:
        assert sum(r["distribution"]) == 500 and 0 <= r["win"] <= r["podium"] <= r["points"] <= 1


def test_forced_pit_lap_is_respected_then_behaviour_resumes():
    s = state(d=3, used_two=False, lap=20, total=40)
    f = simulate(s, calm(d=3), n=300, seed=2, force={"pit": {1: 27}})
    assert (f.pit_laps[:, 1, 0] == 27).all()
    assert np.all(f.pit_laps[:, 1, 1] == 0)  # one stop satisfies the rule; no forced extra stop

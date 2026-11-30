"""Behavioural tests: the simulator must act like a race, not just run."""

import time

import numpy as np
from stintcast.sim import GREEN, Params, RaceState, simulate


def state(d=3, lap=10, total=40, gaps=None, compound=1, used_two=True):
    used = np.zeros((d, 5), bool)
    used[:, compound] = True
    if used_two:
        used[:, 2] = True
    return RaceState(
        drivers=[f"d{i}" for i in range(d)],
        lap=lap,
        total_laps=total,
        gap=np.array(gaps if gaps is not None else [i * 3.0 for i in range(d)]),
        compound=np.full(d, compound),
        tyre_age=np.full(d, 5),
        stops=np.zeros(d, int),
        used=used,
        alive=np.ones(d, bool),
        track=GREEN,
    )


def calm(d=3, pace=None, **kw):
    """No incidents, no rain, no pit stops, no noise: only pace and traffic."""
    base = {
        "pace": np.array(pace if pace is not None else [90.0] * d),
        "pace_sd": np.zeros(d),
        "noise_sd": np.zeros(d),
        "crash_hazard": 0.0,
        "mech_hazard": 0.0,
        "background_sc": 0.0,
        "background_vsc": 0.0,
        "pit_logit": (-50.0, 0.0, 0.0, 0.0),
    }
    base.update(kw)
    return Params(**base)


def test_equal_pace_keeps_order():
    f = simulate(state(), calm(), n=200, seed=1)
    assert (f.finish == np.array([1, 2, 3])).all()
    assert not f.dnf.any() and (f.first_neutral_lap == 0).all()


def test_faster_car_passes_only_when_overtaking_is_possible():
    s = state(d=2, gaps=[0.0, 3.0])
    pace = [91.0, 89.0]  # the car behind is 2 s/lap faster
    easy = simulate(s, calm(d=2, pace=pace, overtake_d0=0.5), n=500, seed=2)
    hard = simulate(s, calm(d=2, pace=pace, overtake_d0=8.0), n=500, seed=2)
    assert easy.win()[1] > 0.95  # gets past
    assert hard.win()[1] < 0.05  # stuck behind on a track where you can't pass


def test_retirement_rate_matches_hazard():
    h, laps = 0.002, 30
    f = simulate(state(d=10, lap=10, total=10 + laps), calm(d=10, mech_hazard=h), n=4000, seed=3)
    expected = 1 - (1 - h) ** laps
    assert abs(f.dnf.mean() - expected) < 0.01
    assert (f.dnf_cause[f.dnf] == 2).all()


def test_crashes_bring_out_safety_cars():
    f = simulate(state(d=10), calm(d=10, crash_hazard=0.002, crash_to_sc=1.0, crash_to_vsc=0.0), n=3000, seed=4)
    crashed = (f.dnf_cause == 1).any(1)
    assert crashed.mean() > 0.2
    assert (f.first_sc_lap[crashed] > 0).all()  # every future with a crash had a safety car


def test_forced_safety_car_closes_the_gap():
    s = state(d=2, gaps=[0.0, 20.0], total=20)
    leader_faster = [89.5, 90.0]
    free = simulate(s, calm(d=2, pace=leader_faster, overtake_d0=0.0), n=300, seed=5)
    with_sc = simulate(s, calm(d=2, pace=[90.0, 89.0], overtake_d0=0.0, sc_laps=(3.0, 0.1)), n=300, seed=5, force={"sc_lap": 12})
    assert free.win()[0] == 1.0  # 20 s ahead and faster: always wins
    assert (with_sc.first_sc_lap == 12).all()
    assert with_sc.win()[1] > 0.9  # bunched up, the faster car then passes


def test_dry_race_forces_a_second_compound():
    f = simulate(state(d=5, used_two=False), calm(d=5), n=500, seed=6)
    assert (f.pit_laps[:, :, 0] > 0).all()  # every car stops at least once


def test_rain_forces_intermediates():
    f = simulate(state(d=5), calm(d=5, rain_stop_hazard=0.0), n=300, seed=7, force={"rain_lap": 15})  # a lasting shower
    assert (f.rain_lap == 15).all()
    assert (f.pit_laps[:, :, 0] >= 15).all()


def test_fast_enough_for_live_use():
    d = 20
    s = state(d=d, lap=5, total=58, used_two=False)
    p = Params(pace=np.linspace(90, 92, d), pace_sd=np.full(d, 0.2), noise_sd=np.full(d, 0.4))
    t = time.perf_counter()
    f = simulate(s, p, n=10_000, seed=8)
    assert time.perf_counter() - t < 6.0
    assert abs(f.win().sum() - 1) < 1e-9 and (np.sort(f.finish, axis=1) == np.arange(1, d + 1)).all()


def test_position_bands_follow_the_race():
    s = state(d=2, gaps=[0.0, 3.0], total=20)
    f = simulate(s, calm(d=2, pace=[91.0, 89.0], overtake_d0=0.5), n=400, seed=9, track_positions=True)
    b = f.position_bands
    assert b.shape == (10, 2, 5)
    assert b[0, 0, 2] == 1  # leader still leads right away
    assert b[-1, 1, 2] == 1  # the faster car leads at the flag in the median future
    assert (np.diff(b, axis=2) >= 0).all()  # percentiles are ordered

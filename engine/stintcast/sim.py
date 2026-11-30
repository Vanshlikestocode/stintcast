"""Vectorised Monte Carlo race simulator.

Plays N complete futures of a race forward from any lap. Every future can contain safety cars,
virtual safety cars, crashes, mechanical failures, rain, pit stops by every car, tyre wear,
fuel burn and traffic. Each future also logs what happened in it, so outcomes can later be
explained ("a safety car in the next 10 laps changes the winner's chances from X to Y").

Shapes: N futures x D drivers. Compound index: 0 SOFT, 1 MEDIUM, 2 HARD, 3 INTERMEDIATE, 4 WET.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

COMPOUNDS = ("SOFT", "MEDIUM", "HARD", "INTERMEDIATE", "WET")
DRY = 3  # indices below this are slicks
GREEN, SC, VSC = 0, 1, 2


@dataclass
class RaceState:
    """The race as it stands after `lap` completed laps (lap 0 = on the grid)."""

    drivers: list[str]
    lap: int
    total_laps: int
    gap: np.ndarray  # seconds behind the leader (D,)
    compound: np.ndarray  # int (D,)
    tyre_age: np.ndarray  # laps on the current set (D,)
    stops: np.ndarray  # pit stops made (D,)
    used: np.ndarray  # bool (D, 5): compounds used so far
    alive: np.ndarray  # bool (D,)
    track: int = GREEN
    track_laps_left: int = 0
    raining: bool = False


@dataclass
class Params:
    """Everything the simulator needs to know about this race and these cars."""

    pace: np.ndarray  # expected green lap time now, on fresh tyres of the current compound family (D,)
    pace_sd: np.ndarray  # uncertainty in that estimate (D,): sampled once per future
    noise_sd: np.ndarray  # lap-to-lap scatter (D,)
    deg: np.ndarray = field(default_factory=lambda: np.array([0.09, 0.06, 0.04, 0.08, 0.05]))  # s per lap of tyre age
    compound_offset: np.ndarray = field(default_factory=lambda: np.array([0.0, 0.35, 0.7, 0.0, 0.0]))  # fresh-tyre deficit vs SOFT
    fuel_per_lap: float = -0.055  # lap time change per lap as fuel burns
    pit_loss: float = 22.0
    pit_loss_sd: float = 1.0
    pit_factor_sc: float = 0.55
    pit_factor_vsc: float = 0.7
    sc_slowdown: float = 1.45
    vsc_slowdown: float = 1.35
    sc_gap: float = 0.8  # spacing behind the safety car
    sc_laps: tuple[float, float] = (4.0, 1.5)  # mean, sd of safety-car length
    vsc_laps: tuple[float, float] = (2.0, 0.8)
    background_sc: float = 0.004  # per lap, causes other than modelled crashes (debris etc.)
    background_vsc: float = 0.006
    crash_hazard: float = 0.0006  # per driver per lap
    lap1_crash_factor: float = 12.0
    mech_hazard: np.ndarray | float = 0.0004  # per driver per lap (can be per team)
    crash_to_sc: float = 0.55
    crash_to_vsc: float = 0.3
    rain_hazard: float = 0.0  # per lap probability that rain starts
    rain_stop_hazard: float = 0.08
    rain_slick_penalty: float = 9.0  # s per lap on slicks in the wet
    inter_dry_penalty: float = 4.0  # s per lap on intermediates once dry
    # rival pit behaviour: logit of pitting this lap
    stint_life: np.ndarray = field(default_factory=lambda: np.array([16.0, 24.0, 32.0, 30.0, 30.0]))
    pit_logit: tuple[float, float, float, float] = (-7.0, 5.5, 2.2, 1.5)  # bias, age/life, under SC/VSC, compound rule urgency
    overtake_d0: float = 0.8  # pace advantage (s/lap) that gives a 50% chance to pass
    overtake_scale: float = 0.35
    min_gap: float = 0.35  # following distance when stuck
    dirty_air: float = 0.3  # extra time lost when stuck behind


@dataclass
class Futures:
    drivers: list[str]
    finish: np.ndarray  # (N, D) finishing position, 1 = winner
    dnf: np.ndarray  # (N, D) bool
    dnf_cause: np.ndarray  # (N, D) 0 none, 1 crash, 2 mechanical
    first_neutral_lap: np.ndarray  # (N,) first lap a SC/VSC started (0 = none)
    first_sc_lap: np.ndarray  # (N,) first full safety car (0 = none)
    rain_lap: np.ndarray  # (N,) lap rain started (0 = none)
    pit_laps: np.ndarray  # (N, D, 4) laps of first four stops (0 = none)
    start_lap: int
    position_bands: np.ndarray | None = None  # (laps ahead, D, 5): 10/25/50/75/90th percentile running position

    def win(self) -> np.ndarray:
        return (self.finish == 1).mean(0)

    def top(self, k: int) -> np.ndarray:
        return (self.finish <= k).mean(0)


def _sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


BANDS = (10, 25, 50, 75, 90)


def simulate(state: RaceState, p: Params, n: int = 10_000, seed: int | None = None, force: dict | None = None, track_positions: bool = False) -> Futures:
    """Simulate `n` futures. `force` pins events for what-if questions:
    {"sc_lap": 30} a safety car starts on lap 30; {"rain_lap": 40}; {"pit": {driver_index: lap}}."""
    rng = np.random.default_rng(seed)
    force = force or {}
    D, L0, T = len(state.drivers), state.lap, state.total_laps
    cum = np.tile(state.gap.astype(float), (n, 1))
    pace = p.pace + p.pace_sd * rng.standard_normal((n, D))  # each future draws its own "true" pace
    comp = np.tile(state.compound, (n, 1))
    age = np.tile(state.tyre_age.astype(float), (n, 1))
    stops = np.tile(state.stops, (n, 1))
    used = np.tile(state.used, (n, 1, 1))
    alive = np.tile(state.alive, (n, 1))
    dnf_lap = np.where(alive, 0, max(L0, 1)).astype(int)
    dnf_cause = np.zeros((n, D), dtype=np.int8)
    track = np.full(n, state.track)
    left = np.full(n, state.track_laps_left, dtype=float)
    rain = np.full(n, state.raining)
    first_neutral = np.zeros(n, dtype=int)
    first_sc = np.zeros(n, dtype=int)
    rain_lap = np.zeros(n, dtype=int)
    pit_laps = np.zeros((n, D, 4), dtype=int)
    mech = np.broadcast_to(np.asarray(p.mech_hazard, dtype=float), (D,))
    bands = []
    rows = np.arange(n)[:, None]
    cols = np.arange(D)

    for lap in range(L0 + 1, T + 1):
        laps_left = T - lap
        # 1. incidents
        crash_h = p.crash_hazard * (p.lap1_crash_factor if lap == 1 else 1.0)
        crash = alive & (rng.random((n, D)) < crash_h)
        broke = alive & ~crash & (rng.random((n, D)) < mech)
        out = crash | broke
        dnf_cause[crash], dnf_cause[broke] = 1, 2
        dnf_lap[out] = lap
        alive &= ~out

        # 2. neutralisation: crashes and background causes; a forced SC overrides
        green = track == GREEN
        u = rng.random(n)
        any_crash = crash.any(1)
        start_sc = green & ((any_crash & (u < p.crash_to_sc)) | (~any_crash & (u < p.background_sc)))
        start_vsc = green & ~start_sc & ((any_crash & (u < p.crash_to_sc + p.crash_to_vsc)) | (~any_crash & (rng.random(n) < p.background_vsc)))
        if force.get("sc_lap") == lap:
            start_sc, start_vsc = np.ones(n, bool), np.zeros(n, bool)
        track[start_sc], track[start_vsc] = SC, VSC
        left[start_sc] = np.maximum(1, rng.normal(*p.sc_laps, start_sc.sum()).round())
        left[start_vsc] = np.maximum(1, rng.normal(*p.vsc_laps, start_vsc.sum()).round())
        new_neutral = (start_sc | start_vsc) & (first_neutral == 0)
        first_neutral[new_neutral] = lap
        first_sc[start_sc & (first_sc == 0)] = lap

        # 3. weather
        starts = ~rain & (rng.random(n) < p.rain_hazard)
        if force.get("rain_lap") == lap:
            starts = ~rain
        rain_lap[starts & (rain_lap == 0)] = lap
        rain = (rain | starts) & ~(rain & (rng.random(n) < p.rain_stop_hazard))

        # 4. pit decisions (dry races must use two slick compounds unless wet tyres were used)
        needs_rule = (~rain[:, None]) & (used[:, :, :DRY].sum(2) < 2) & ~used[:, :, DRY:].any(2)
        if laps_left > 0:
            life = p.stint_life[comp]
            urgency = needs_rule * np.clip(1.0 - laps_left / 12.0, 0, 1) * 6.0
            logit = (
                p.pit_logit[0]
                + p.pit_logit[1] * (age / life)
                + p.pit_logit[2] * (track != GREEN)[:, None]
                + p.pit_logit[3] * urgency
            )
            want = rng.random((n, D)) < _sigmoid(logit)
            wrong_tyre = (rain[:, None] & (comp < DRY)) | (~rain[:, None] & (comp >= DRY) & (age > 1))
            want |= wrong_tyre & (rng.random((n, D)) < 0.7)
            want |= needs_rule & (laps_left <= 1)
            for di, at in force.get("pit", {}).items():
                if lap < at:
                    want[:, di] = False  # stays out until the chosen lap
                elif lap == at:
                    want[:, di] = True  # afterwards the normal behaviour resumes
            pit = want & alive & (laps_left >= 1)
        else:
            pit = np.zeros((n, D), bool)

        # 5. lap times
        lap_time = pace + p.fuel_per_lap * (lap - L0) + p.compound_offset[comp] + p.deg[comp] * age
        lap_time = lap_time + p.noise_sd * rng.standard_normal((n, D), dtype=np.float32)
        wet_slicks = rain[:, None] & (comp < DRY)
        lap_time += wet_slicks * p.rain_slick_penalty + (~rain[:, None] & (comp >= DRY)) * p.inter_dry_penalty
        base = np.median(pace, axis=1, keepdims=True)
        lap_time = np.where((track == SC)[:, None], base * p.sc_slowdown, lap_time)
        lap_time = np.where((track == VSC)[:, None], np.maximum(lap_time, base * p.vsc_slowdown), lap_time)

        if pit.any():
            factor = np.where(track == SC, p.pit_factor_sc, np.where(track == VSC, p.pit_factor_vsc, 1.0))[:, None]
            loss = p.pit_loss * factor + p.pit_loss_sd * rng.standard_normal((n, D))
            lap_time = lap_time + pit * loss
            # new tyres: wets in the rain, otherwise a slick chosen for the remaining distance
            dry_choice = np.where(laps_left > 28, 2, np.where(laps_left > 14, 1, 0))
            # a car that still owes the two-compound rule takes a slick it hasn't used
            unused_alt = np.where(used[rows, cols, dry_choice], np.where(dry_choice == 2, 1, 2), dry_choice)
            new_comp = np.where(rain[:, None], 3, np.where(needs_rule, unused_alt, dry_choice))
            k = np.minimum(stops, 3)
            pit_laps[rows, cols, k] = np.where(pit, lap, pit_laps[rows, cols, k])
            comp = np.where(pit, new_comp, comp)
            age = np.where(pit, 0, age)
            stops = stops + pit
            used[rows, cols, comp] |= pit

        new_cum = cum + np.where(alive, lap_time, 0.0)

        # 6-7. traffic, overtaking and safety-car bunching, walked car by car in running order.
        # Arrays are gathered into order once and transposed so each position is a contiguous row.
        g = track == GREEN
        bunch = track == SC
        if g.any() or bunch.any():
            order = np.argsort(np.where(alive, cum, np.inf), axis=1)
            o_cum = np.take_along_axis(new_cum, order, 1).T.copy()
            o_lt = np.take_along_axis(lap_time, order, 1).T
            o_alive = np.take_along_axis(alive, order, 1).T
            o_pit = np.take_along_axis(pit, order, 1).T
            u = rng.random((D, n))
            jitter = rng.random((D, n))
            for k in range(1, D):
                ok = o_alive[k] & o_alive[k - 1]
                t_me, t_ahead = o_cum[k], o_cum[k - 1]
                close = ok & g & (t_me < t_ahead + p.min_gap)
                passes = u[k] < _sigmoid((o_lt[k - 1] - o_lt[k] - p.overtake_d0) / p.overtake_scale)
                stuck = close & ~passes & ~o_pit[k]
                t_me = np.where(stuck, t_ahead + p.min_gap + p.dirty_air * jitter[k], t_me)
                o_cum[k] = np.where(ok & bunch, np.minimum(t_me, t_ahead + p.sc_gap), t_me)
            np.put_along_axis(new_cum, order, o_cum.T, axis=1)

        cum = new_cum
        if track_positions:
            pos = np.argsort(np.argsort(np.where(alive, cum, 1e9 - dnf_lap * 1e3), axis=1), axis=1) + 1
            bands.append(np.percentile(pos, BANDS, axis=0).T)  # (D, 5)
        age = age + 1
        left = left - (track != GREEN)
        track = np.where(left <= 0, GREEN, track)

    # classification: finishers by time, then retirements by how far they got
    key = np.where(alive, cum, 1e9 - dnf_lap * 1e3)
    finish = np.argsort(np.argsort(key, axis=1), axis=1) + 1
    return Futures(state.drivers, finish, ~alive, dnf_cause, first_neutral, first_sc, rain_lap, pit_laps, L0, np.array(bands) if bands else None)


def to_json(state: RaceState, p: Params) -> dict:
    """State and parameters in the shape the browser engine (web/src/lib/sim.ts) expects."""
    r = lambda a, k=4: [round(float(x), k) for x in np.ravel(a)]
    D = len(state.drivers)
    return {
        "state": {
            "drivers": state.drivers, "lap": state.lap, "totalLaps": state.total_laps, "gap": r(state.gap, 3),
            "compound": [int(x) for x in state.compound], "tyreAge": r(state.tyre_age, 1), "stops": [int(x) for x in state.stops],
            "used": [[bool(x) for x in row] for row in state.used], "alive": [bool(x) for x in state.alive],
            "track": int(state.track), "trackLapsLeft": int(state.track_laps_left), "raining": bool(state.raining),
        },
        "params": {
            "pace": r(p.pace, 3), "paceSd": r(p.pace_sd), "noiseSd": r(p.noise_sd), "deg": r(p.deg), "compoundOffset": r(p.compound_offset),
            "fuelPerLap": round(p.fuel_per_lap, 4), "pitLoss": round(p.pit_loss, 2), "pitLossSd": p.pit_loss_sd, "pitFactorSc": p.pit_factor_sc,
            "pitFactorVsc": p.pit_factor_vsc, "scSlowdown": p.sc_slowdown, "vscSlowdown": p.vsc_slowdown, "scGap": p.sc_gap,
            "scLaps": r(p.sc_laps, 2), "vscLaps": r(p.vsc_laps, 2), "backgroundSc": round(p.background_sc, 6), "backgroundVsc": round(p.background_vsc, 6),
            "crashHazard": round(p.crash_hazard, 6), "lap1CrashFactor": round(p.lap1_crash_factor, 3),
            "mechHazard": r(np.broadcast_to(np.asarray(p.mech_hazard, dtype=float), (D,)), 6), "crashToSc": p.crash_to_sc, "crashToVsc": p.crash_to_vsc,
            "rainHazard": round(p.rain_hazard, 6), "rainStopHazard": p.rain_stop_hazard, "rainSlickPenalty": p.rain_slick_penalty,
            "interDryPenalty": p.inter_dry_penalty, "stintLife": r(p.stint_life, 2), "pitLogit": r(p.pit_logit), "overtakeD0": round(p.overtake_d0, 4),
            "overtakeScale": round(p.overtake_scale, 4), "minGap": p.min_gap, "dirtyAir": p.dirty_air,
        },
    }

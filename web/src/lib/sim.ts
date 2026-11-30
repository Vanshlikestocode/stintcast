/**
 * Browser port of engine/stintcast/sim.py, used for what-if questions (force a safety car, rain or
 * a pit stop) without a server. Same model and same order of operations; a parity test compares
 * its win probabilities with the Python engine's on the same inputs.
 */

export type SimState = {
  drivers: string[];
  lap: number;
  totalLaps: number;
  gap: number[];
  compound: number[]; // 0 S, 1 M, 2 H, 3 I, 4 W
  tyreAge: number[];
  stops: number[];
  used: boolean[][]; // [driver][compound]
  alive: boolean[];
  track: number; // 0 green, 1 SC, 2 VSC
  trackLapsLeft: number;
  raining: boolean;
};

export type SimParams = {
  pace: number[];
  paceSd: number[];
  noiseSd: number[];
  deg: number[];
  compoundOffset: number[];
  fuelPerLap: number;
  pitLoss: number;
  pitLossSd: number;
  pitFactorSc: number;
  pitFactorVsc: number;
  scSlowdown: number;
  vscSlowdown: number;
  scGap: number;
  scLaps: [number, number];
  vscLaps: [number, number];
  backgroundSc: number;
  backgroundVsc: number;
  crashHazard: number;
  lap1CrashFactor: number;
  mechHazard: number[];
  crashToSc: number;
  crashToVsc: number;
  rainHazard: number;
  rainStopHazard: number;
  rainSlickPenalty: number;
  interDryPenalty: number;
  stintLife: number[];
  pitLogit: [number, number, number, number];
  overtakeD0: number;
  overtakeScale: number;
  minGap: number;
  dirtyAir: number;
};

export type Force = { scLap?: number; rainLap?: number; pit?: Record<number, number> };

export type SimResult = {
  n: number;
  win: number[];
  podium: number[];
  points: number[];
  dnf: number[];
  expectedPosition: number[];
  positionCounts: number[][]; // [driver][position-1]
};

const DRY = 3;

/** Small, fast, seedable PRNG (mulberry32) with Box-Muller normals. */
export function rng(seed: number) {
  let a = seed >>> 0;
  let spare: number | null = null;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    if (spare !== null) {
      const s = spare;
      spare = null;
      return s;
    }
    let u = 0;
    while (u === 0) u = uniform();
    const v = uniform();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
  return { uniform, normal };
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function simulate(s: SimState, p: SimParams, n = 3000, seed = 1, force: Force = {}): SimResult {
  const R = rng(seed);
  const D = s.drivers.length;
  const T = s.totalLaps;
  const counts = Array.from({ length: D }, () => new Array(D).fill(0));
  const dnfCount = new Array(D).fill(0);

  const cum = new Float64Array(D);
  const pace = new Float64Array(D);
  const comp = new Int8Array(D);
  const age = new Float64Array(D);
  const stops = new Int16Array(D);
  const used = new Uint8Array(D * 5);
  const alive = new Uint8Array(D);
  const dnfLap = new Int16Array(D);
  const lapTime = new Float64Array(D);
  const pit = new Uint8Array(D);
  const order = new Array<number>(D);

  for (let sim = 0; sim < n; sim++) {
    for (let i = 0; i < D; i++) {
      cum[i] = s.gap[i];
      pace[i] = p.pace[i] + p.paceSd[i] * R.normal();
      comp[i] = s.compound[i];
      age[i] = s.tyreAge[i];
      stops[i] = s.stops[i];
      for (let c = 0; c < 5; c++) used[i * 5 + c] = s.used[i][c] ? 1 : 0;
      alive[i] = s.alive[i] ? 1 : 0;
      dnfLap[i] = s.alive[i] ? 0 : Math.max(s.lap, 1);
    }
    let track = s.track;
    let left = s.trackLapsLeft;
    let rain = s.raining;

    for (let lap = s.lap + 1; lap <= T; lap++) {
      const lapsLeft = T - lap;
      // 1. incidents
      const crashH = p.crashHazard * (lap === 1 ? p.lap1CrashFactor : 1);
      let anyCrash = false;
      for (let i = 0; i < D; i++) {
        if (!alive[i]) continue;
        if (R.uniform() < crashH) {
          alive[i] = 0;
          dnfLap[i] = lap;
          anyCrash = true;
        } else if (R.uniform() < p.mechHazard[i]) {
          alive[i] = 0;
          dnfLap[i] = lap;
        }
      }
      // 2. neutralisation
      if (track === 0) {
        const u = R.uniform();
        let sc = anyCrash ? u < p.crashToSc : u < p.backgroundSc;
        let vsc = !sc && (anyCrash ? u < p.crashToSc + p.crashToVsc : R.uniform() < p.backgroundVsc);
        if (force.scLap === lap) {
          sc = true;
          vsc = false;
        }
        if (sc) {
          track = 1;
          left = Math.max(1, Math.round(p.scLaps[0] + p.scLaps[1] * R.normal()));
        } else if (vsc) {
          track = 2;
          left = Math.max(1, Math.round(p.vscLaps[0] + p.vscLaps[1] * R.normal()));
        }
      } else if (force.scLap === lap) {
        track = 1;
        left = Math.max(1, Math.round(p.scLaps[0]));
      }
      // 3. weather
      let starts = !rain && R.uniform() < p.rainHazard;
      if (force.rainLap === lap) starts = !rain;
      const stops_ = rain && R.uniform() < p.rainStopHazard;
      rain = (rain || starts) && !stops_;

      // 4. pit decisions
      for (let i = 0; i < D; i++) {
        pit[i] = 0;
        if (!alive[i] || lapsLeft < 1) continue;
        let dryUsed = 0;
        let wetUsed = false;
        for (let c = 0; c < DRY; c++) dryUsed += used[i * 5 + c];
        for (let c = DRY; c < 5; c++) wetUsed ||= used[i * 5 + c] === 1;
        const needsRule = !rain && dryUsed < 2 && !wetUsed;
        const urgency = needsRule ? Math.min(1, Math.max(0, 1 - lapsLeft / 12)) * 6 : 0;
        const logit = p.pitLogit[0] + p.pitLogit[1] * (age[i] / p.stintLife[comp[i]]) + p.pitLogit[2] * (track !== 0 ? 1 : 0) + p.pitLogit[3] * urgency;
        let want = R.uniform() < sigmoid(logit);
        const wrongTyre = (rain && comp[i] < DRY) || (!rain && comp[i] >= DRY && age[i] > 1);
        if (wrongTyre && R.uniform() < 0.7) want = true;
        if (needsRule && lapsLeft <= 1) want = true;
        const at = force.pit?.[i];
        if (at !== undefined) {
          if (lap < at) want = false;
          else if (lap === at) want = true;
        }
        if (want) {
          pit[i] = 1;
          const dryChoice = lapsLeft > 28 ? 2 : lapsLeft > 14 ? 1 : 0;
          const alt = used[i * 5 + dryChoice] ? (dryChoice === 2 ? 1 : 2) : dryChoice;
          const next = rain ? 3 : needsRule ? alt : dryChoice;
          comp[i] = next;
          used[i * 5 + next] = 1;
          stops[i] += 1;
        }
      }

      // 5. lap times
      const sorted = [...pace].sort((a, b) => a - b);
      const base = sorted[Math.floor(D / 2)];
      for (let i = 0; i < D; i++) {
        if (!alive[i]) {
          lapTime[i] = 0;
          continue;
        }
        let t = pace[i] + p.fuelPerLap * (lap - s.lap) + p.compoundOffset[comp[i]] + p.deg[comp[i]] * (pit[i] ? 0 : age[i]) + p.noiseSd[i] * R.normal();
        if (rain && comp[i] < DRY) t += p.rainSlickPenalty;
        if (!rain && comp[i] >= DRY) t += p.interDryPenalty;
        if (track === 1) t = base * p.scSlowdown;
        else if (track === 2) t = Math.max(t, base * p.vscSlowdown);
        if (pit[i]) {
          const factor = track === 1 ? p.pitFactorSc : track === 2 ? p.pitFactorVsc : 1;
          t += p.pitLoss * factor + p.pitLossSd * R.normal();
          age[i] = 0;
        }
        lapTime[i] = t;
      }

      // 6-7. traffic, overtaking, safety-car bunching in running order
      for (let i = 0; i < D; i++) order[i] = i;
      order.sort((a, b) => (alive[a] ? cum[a] : Infinity) - (alive[b] ? cum[b] : Infinity));
      for (let i = 0; i < D; i++) if (alive[i]) cum[i] += lapTime[i];
      for (let k = 1; k < D; k++) {
        const me = order[k];
        const ahead = order[k - 1];
        if (!alive[me] || !alive[ahead]) continue;
        if (track === 0 && cum[me] < cum[ahead] + p.minGap && !pit[me]) {
          const passes = R.uniform() < sigmoid((lapTime[ahead] - lapTime[me] - p.overtakeD0) / p.overtakeScale);
          if (!passes) cum[me] = cum[ahead] + p.minGap + p.dirtyAir * R.uniform();
        }
        if (track === 1) cum[me] = Math.min(cum[me], cum[ahead] + p.scGap);
      }

      for (let i = 0; i < D; i++) age[i] += 1;
      if (track !== 0) {
        left -= 1;
        if (left <= 0) track = 0;
      }
    }

    // classification
    for (let i = 0; i < D; i++) order[i] = i;
    order.sort((a, b) => (alive[a] ? cum[a] : 1e9 - dnfLap[a] * 1e3) - (alive[b] ? cum[b] : 1e9 - dnfLap[b] * 1e3));
    order.forEach((d, k) => {
      counts[d][k] += 1;
    });
    for (let i = 0; i < D; i++) if (!alive[i]) dnfCount[i] += 1;
  }

  const frac = (d: number, k: number) => counts[d].slice(0, k).reduce((a, b) => a + b, 0) / n;
  return {
    n,
    win: s.drivers.map((_, d) => frac(d, 1)),
    podium: s.drivers.map((_, d) => frac(d, 3)),
    points: s.drivers.map((_, d) => frac(d, 10)),
    dnf: dnfCount.map((c) => c / n),
    expectedPosition: counts.map((c) => c.reduce((a, x, k) => a + x * (k + 1), 0) / n),
    positionCounts: counts,
  };
}

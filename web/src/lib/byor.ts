/**
 * "Bring your race": turn a timing CSV into the simulator's state and parameters, in the browser.
 * A lighter version of engine/stintcast/fit.py estimate(): pace from laps measured against the field on the
 * same lap, tyre wear and hazards from league-wide defaults, pit loss from the file when it has pit stops.
 */
import type { SimParams, SimState } from "./sim.ts";

export type LapRow = { driver: string; team: string; lap: number; time: number; position: number | null; compound: string; pit: boolean };
export type Estimate = {
  drivers: { code: string; team: string }[];
  lap: number;
  state: SimState;
  params: SimParams;
  notes: { laps: number; pitLoss: number; pitLossFrom: "your data" | "default"; retired: string[]; paceLaps: number };
};

export const COLUMNS = ["driver", "team", "lap", "lap_time", "position", "compound", "pit"] as const;
const CIDX: Record<string, number> = { S: 0, M: 1, H: 2, I: 3, W: 4 };
const median = (x: number[]) => {
  if (!x.length) return NaN;
  const s = [...x].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** "1:32.345", "92.345" or "92,345" seconds. */
function seconds(v: string): number {
  const t = v.trim().replace(",", ".");
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number(t);
}

/** Parses the CSV; throws an Error whose message tells the user what to fix. */
export function parseCsv(text: string): LapRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error("The file has no lap rows.");
  const sep = lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase());
  const col = Object.fromEntries(COLUMNS.map((c) => [c, head.indexOf(c)]));
  for (const c of ["driver", "lap", "lap_time"] as const) if (col[c] < 0) throw new Error(`Missing the "${c}" column. Expected: ${COLUMNS.join(", ")}.`);
  const rows: LapRow[] = [];
  lines.slice(1).forEach((line, k) => {
    const f = line.split(sep);
    const get = (c: (typeof COLUMNS)[number]) => (col[c] >= 0 ? (f[col[c]] ?? "").trim() : "");
    const lap = Number(get("lap"));
    const time = seconds(get("lap_time"));
    if (!get("driver") || !Number.isInteger(lap) || lap < 1) throw new Error(`Row ${k + 2}: needs a driver and a whole lap number from 1.`);
    if (!(time > 0 && time < 1000)) throw new Error(`Row ${k + 2}: lap_time "${get("lap_time")}" isn't a time in seconds (or m:ss.sss).`);
    const pos = Number(get("position"));
    rows.push({
      driver: get("driver").slice(0, 24),
      team: get("team").slice(0, 40),
      lap,
      time,
      position: get("position") && Number.isFinite(pos) ? pos : null,
      compound: get("compound").toUpperCase().slice(0, 1),
      pit: ["1", "true", "yes", "y"].includes(get("pit").toLowerCase()),
    });
  });
  const drivers = new Set(rows.map((r) => r.driver));
  if (drivers.size < 2) throw new Error("Need at least two drivers.");
  if (drivers.size > 60) throw new Error("More than 60 drivers: is the driver column right?");
  return rows;
}

/** State after the last lap in the file, plus parameters for the rest of a `totalLaps` race. */
export function estimate(rows: LapRow[], totalLaps: number, defaults: SimParams): Estimate {
  const codes = [...new Set(rows.map((r) => r.driver))];
  const D = codes.length;
  const idx = new Map(codes.map((c, i) => [c, i]));
  const L = Math.max(...rows.map((r) => r.lap));
  if (!(totalLaps > L)) throw new Error(`The race length must be more than the ${L} laps already in the file.`);
  const by: LapRow[][] = codes.map(() => []);
  for (const r of rows) by[idx.get(r.driver)!].push(r);
  by.forEach((b) => b.sort((a, c) => a.lap - c.lap));

  // field median per lap, and which laps were slowed for everyone (safety car, rain)
  const perLap = new Map<number, number[]>();
  for (const r of rows) perLap.set(r.lap, [...(perLap.get(r.lap) ?? []), r.time]);
  const field = new Map([...perLap].map(([l, t]) => [l, median(t)]));
  const green = median([...field.values()]);
  const typical = median(rows.filter((r) => r.time < green * 1.07).map((r) => r.time));

  // tyres: age since the last stop; stops; compounds used
  const compound = new Array<number>(D).fill(1);
  const age = new Array<number>(D).fill(0);
  const stops = new Array<number>(D).fill(0);
  const used = codes.map(() => [false, false, false, false, false]);
  const ageOn = new Map<LapRow, number>();
  by.forEach((b, i) => {
    let a = 0;
    for (const r of b) {
      ageOn.set(r, a);
      if (r.compound in CIDX) {
        compound[i] = CIDX[r.compound];
        used[i][compound[i]] = true;
      }
      a += 1;
      if (r.pit) {
        stops[i] += 1;
        a = 0;
      }
    }
    age[i] = a;
    used[i][compound[i]] = true;
  });

  // pace: clean laps, tyre-corrected, against the field's median on the same lap
  const clean = (r: LapRow, k: number, b: LapRow[]) =>
    r.lap > 1 && !r.pit && !b[k - 1]?.pit && field.get(r.lap)! < green * 1.07 && (perLap.get(r.lap)?.length ?? 0) >= 3 && r.time < field.get(r.lap)! * 1.07;
  const adj = (r: LapRow) => {
    const c = CIDX[r.compound] ?? 1;
    return r.time - defaults.compoundOffset[c] - defaults.deg[c] * (ageOn.get(r) ?? 0);
  };
  const lapAdj = new Map<number, number[]>();
  const usable: { i: number; r: LapRow }[] = [];
  by.forEach((b, i) =>
    b.forEach((r, k) => {
      if (!clean(r, k, b)) return;
      usable.push({ i, r });
      lapAdj.set(r.lap, [...(lapAdj.get(r.lap) ?? []), adj(r)]);
    }),
  );
  const lapMed = new Map([...lapAdj].map(([l, v]) => [l, median(v)]));
  const rel: number[][] = codes.map(() => []);
  for (const { i, r } of usable) rel[i].push(adj(r) - lapMed.get(r.lap)!);
  const recent = usable.filter(({ r }) => r.lap > L - 6).map(({ r }) => adj(r));
  const base = median(recent.length >= 3 ? recent : usable.map(({ r }) => adj(r))) || typical;
  const PRIOR_SD = 0.6; // with no laps, a driver could be anywhere in a broad field
  const pace: number[] = [];
  const paceSd: number[] = [];
  const noiseSd: number[] = [];
  rel.forEach((x) => {
    const c = x.length ? median(x) : 0;
    const spread = x.length >= 3 ? Math.min(1.5, Math.max(0.3, 1.4826 * median(x.map((v) => Math.abs(v - c))))) : 0.6;
    const prec = 1 / PRIOR_SD ** 2 + x.length / spread ** 2;
    pace.push(base + (x.length / spread ** 2) * c / prec);
    paceSd.push(Math.sqrt(1 / prec));
    noiseSd.push(spread);
  });

  // pit loss: in-lap plus out-lap, against the driver's clean pace, when the file has stops
  const losses: number[] = [];
  by.forEach((b, i) =>
    b.forEach((r, k) => {
      const out = b[k + 1];
      if (r.pit && out && out.lap === r.lap + 1 && field.get(r.lap)! < green * 1.07) losses.push(r.time + out.time - 2 * pace[i]);
    }),
  );
  const measured = losses.filter((x) => x > 5 && x < 60);
  const pitLoss = measured.length >= 2 ? median(measured) : defaults.pitLoss;

  // gaps and who is still running: a car more than one lap behind the leader's count is treated as retired
  const cum = by.map((b) => b.reduce((a, r) => a + r.time, 0));
  const last = by.map((b) => b[b.length - 1].lap);
  const alive = last.map((l) => l >= L - 1);
  const leadTime = Math.min(...cum.filter((_, i) => last[i] === L));
  const gap = cum.map((c, i) => (alive[i] ? c + (L - last[i]) * typical - leadTime : 999));

  const mech = defaults.mechHazard.reduce((a, b) => a + b, 0) / defaults.mechHazard.length;
  return {
    drivers: codes.map((c, i) => ({ code: c, team: by[i].find((r) => r.team)?.team ?? "" })),
    lap: L,
    state: { drivers: codes, lap: L, totalLaps, gap, compound, tyreAge: age, stops, used, alive, track: 0, trackLapsLeft: 0, raining: false },
    params: { ...defaults, pace, paceSd, noiseSd, mechHazard: new Array<number>(D).fill(mech), pitLoss },
    notes: { laps: rows.length, pitLoss, pitLossFrom: measured.length >= 2 ? "your data" : "default", retired: codes.filter((_, i) => !alive[i]), paceLaps: usable.length },
  };
}

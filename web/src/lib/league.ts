/**
 * Stintcast League: fit a league's own results (exported from Racey, PitBot or any results spreadsheet),
 * forecast the next race, and check those forecasts against the league's own past races.
 *
 * Model: each classified finish becomes a rank-normal score (winner high, last low). A driver's strength is
 * the recency-weighted mean of their scores, shrunk toward the field average when they have few races.
 * A race is simulated as strength + uncertainty + race-day noise, with retirements at the league's own rate.
 */
import { rng, type SimParams } from "./sim.ts";

export type ResultRow = {
  race: string; // the race's key as in the file (round number or name)
  raceName: string;
  order: number; // 0 = earliest race
  driver: string;
  team: string;
  position: number | null;
  dnf: boolean;
  incidents: number | null;
  cautions: number | null;
};
export type Field = "race" | "raceName" | "driver" | "position" | "team" | "status" | "incidents" | "cautions";
export type Parsed = { rows: ResultRow[]; mapped: Record<Field, string | null>; races: string[]; drivers: number };

// header spellings seen in league exports and results sheets (compared lower-case, letters and digits only)
const ALIASES: Record<Field, string[]> = {
  race: ["round", "rnd", "racenumber", "race", "raceid", "event", "eventid", "session", "racename", "eventname"],
  raceName: ["race", "racename", "event", "eventname", "track", "circuit"],
  driver: ["driver", "drivername", "name", "displayname", "racer", "custname", "member"],
  position: ["position", "pos", "finish", "fin", "finishposition", "finishpos", "place", "result", "p"],
  team: ["team", "teamname", "constructor", "car", "carclass"],
  status: ["status", "finishstatus", "reasonout", "out", "dnf"],
  incidents: ["incidents", "inc", "incident", "incidentpoints"],
  cautions: ["cautions", "caution", "safetycars", "safetycar", "sc", "yellows", "fullcourseyellows", "fcy"],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const DNF = /dnf|did ?not ?finish|retir|accident|crash|collision|disq|dsq|dns|did ?not ?start|disconnect|mechanical|^out$/i;

/** RFC 4180-style rows: quoted fields may hold separators, quotes ("") and newlines. */
function splitCsv(text: string): string[][] {
  const head = text.slice(0, text.indexOf("\n") >>> 0);
  const sep = (["\t", ";", ","] as const).reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a), ",");
  const out: string[][] = [];
  let row: string[] = [];
  let f = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        f += '"';
        i++;
      } else if (c === '"') q = false;
      else f += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(f);
      f = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(f);
      if (row.some((x) => x.trim())) out.push(row);
      row = [];
      f = "";
    } else f += c;
  }
  row.push(f);
  if (row.some((x) => x.trim())) out.push(row);
  return out;
}

/** Parses a results export; throws an Error whose message tells the user what to fix. */
export function parseResults(text: string): Parsed {
  const lines = splitCsv(text.replace(/^﻿/, ""));
  if (lines.length < 3) throw new Error("The file needs a header row and at least two result rows.");
  if (lines.length > 50_000) throw new Error("That's more than 50,000 rows. Export one season at a time.");
  const head = lines[0].map(norm);
  const mapped = {} as Record<Field, string | null>;
  const col = {} as Record<Field, number>;
  (Object.keys(ALIASES) as Field[]).forEach((f) => {
    const taken = f === "raceName" ? col.race : -1; // race name: a different column from the race key
    const i = ALIASES[f].map((a) => head.findIndex((h, k) => h === a && k !== taken)).find((k) => k >= 0) ?? -1;
    col[f] = i;
    mapped[f] = i >= 0 ? lines[0][i].trim() : null;
  });
  if (col.driver < 0) throw new Error(`No driver column. Name one of: ${ALIASES.driver.slice(0, 4).join(", ")}.`);
  if (col.race < 0) throw new Error("No race column. Add one (round, race or event) so results can be grouped by race.");

  const seen = new Map<string, number>();
  const rows: ResultRow[] = [];
  const within = new Map<string, number>();
  lines.slice(1).forEach((f, k) => {
    const get = (c: Field) => (col[c] >= 0 ? (f[col[c]] ?? "").trim() : "");
    const driver = get("driver").slice(0, 40);
    const race = get("race").slice(0, 60);
    if (!driver || !race) return; // blank or summary rows
    if (!seen.has(race)) seen.set(race, seen.size);
    const n = (within.get(race) ?? 0) + 1;
    within.set(race, n);
    const pos = Number(get("position").replace(/^p/i, ""));
    const status = get("status");
    const posOk = col.position >= 0 ? Number.isFinite(pos) && pos >= 1 && get("position") !== "" : true;
    if (col.position >= 0 && get("position") && !Number.isFinite(pos)) throw new Error(`Row ${k + 2}: position "${get("position")}" isn't a number.`);
    const num = (c: Field) => (get(c) === "" || !Number.isFinite(Number(get(c))) ? null : Number(get(c)));
    rows.push({
      race,
      raceName: (get("raceName") || race).slice(0, 60),
      order: 0,
      driver,
      team: get("team").slice(0, 40),
      position: col.position >= 0 ? (posOk ? pos : null) : n, // no position column: rows are in finishing order
      dnf: status ? DNF.test(status) : !posOk,
      incidents: num("incidents"),
      cautions: num("cautions"),
    });
  });
  // numeric rounds sort by number; anything else keeps file order
  const keys = [...seen.keys()];
  const numeric = keys.every((r) => /^\d+$/.test(r));
  const ordered = numeric ? [...keys].sort((a, b) => Number(a) - Number(b)) : keys;
  const idx = new Map(ordered.map((r, i) => [r, i]));
  rows.forEach((r) => (r.order = idx.get(r.race)!));
  if (ordered.length < 2) throw new Error("Need results from at least two races.");
  return { rows, mapped, races: ordered, drivers: new Set(rows.map((r) => r.driver)).size };
}

/** Standard normal quantile (Acklam), for rank-normal scores. */
function invNorm(p: number): number {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -invNorm(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export type LeagueDriver = { name: string; team: string; rating: number; sd: number; starts: number; wins: number; podiums: number; dnfs: number; dnfRate: number; last: number };
export type LeagueFit = {
  races: number;
  drivers: LeagueDriver[]; // strongest first
  dnfRate: number; // per start
  cautionsPerRace: number | null;
  incidentsPerStart: number | null;
  noise: number; // race-to-race spread of one driver's result, in rank-normal units
};

export const HALF_LIFE = 4; // races: newer results count more
const PRIOR = 2; // races' worth of "average driver" before a driver's own results
const DNF_PRIOR = 5;

export function fitLeague(rows: ResultRow[]): LeagueFit {
  const races = Math.max(...rows.map((r) => r.order)) + 1;
  const byDriver = new Map<string, { team: string; z: number[]; w: number[]; starts: number; wins: number; podiums: number; dnfs: number; last: number }>();
  for (let o = 0; o < races; o++) {
    const race = rows.filter((r) => r.order === o);
    const fin = race.filter((r) => !r.dnf && r.position != null).sort((a, b) => a.position! - b.position!);
    const n = fin.length;
    const w = 0.5 ** ((races - 1 - o) / HALF_LIFE);
    for (const r of race) {
      const d = byDriver.get(r.driver) ?? { team: r.team, z: [], w: [], starts: 0, wins: 0, podiums: 0, dnfs: 0, last: o };
      d.starts += 1;
      d.last = o;
      if (r.team) d.team = r.team;
      if (r.dnf) d.dnfs += 1;
      const k = fin.indexOf(r);
      if (k >= 0 && n >= 2) {
        d.z.push(invNorm((n - k - 0.5) / n));
        d.w.push(w);
        if (k === 0) d.wins += 1;
        if (k < 3) d.podiums += 1;
      }
      byDriver.set(r.driver, d);
    }
  }
  // race-day noise: how far one driver's results scatter around their own average
  let ss = 0;
  let df = 0;
  for (const d of byDriver.values()) {
    if (d.z.length < 2) continue;
    const m = d.z.reduce((a, b) => a + b, 0) / d.z.length;
    ss += d.z.reduce((a, z) => a + (z - m) ** 2, 0);
    df += d.z.length - 1;
  }
  const noise = Math.min(1, Math.max(0.35, df ? Math.sqrt(ss / df) : 0.7));
  const starts = rows.length;
  const dnfRate = rows.filter((r) => r.dnf).length / starts;
  const caut = [...new Set(rows.map((r) => r.order))].map((o) => rows.find((r) => r.order === o && r.cautions != null)?.cautions).filter((x): x is number => x != null);
  const inc = rows.map((r) => r.incidents).filter((x): x is number => x != null);
  const drivers = [...byDriver.entries()].map(([name, d]) => {
    const W = d.w.reduce((a, b) => a + b, 0);
    const rating = d.z.reduce((a, z, i) => a + z * d.w[i], 0) / (W + PRIOR);
    return {
      name,
      team: d.team,
      rating,
      sd: noise / Math.sqrt(W + PRIOR),
      starts: d.starts,
      wins: d.wins,
      podiums: d.podiums,
      dnfs: d.dnfs,
      dnfRate: (d.dnfs + DNF_PRIOR * dnfRate) / (d.starts + DNF_PRIOR),
      last: d.last,
    };
  });
  drivers.sort((a, b) => b.rating - a.rating);
  return {
    races,
    drivers,
    dnfRate,
    cautionsPerRace: caut.length ? caut.reduce((a, b) => a + b, 0) / caut.length : null,
    incidentsPerStart: inc.length ? inc.reduce((a, b) => a + b, 0) / inc.length : null,
    noise,
  };
}

export type Chance = { name: string; team: string; win: number; podium: number; top10: number; expected: number };

/** Chances for the next race. entrants: names (unknown names race as an average newcomer); default: drivers active in the last 5 races. */
export function forecastRace(fit: LeagueFit, entrants?: string[], n = 20000, seed = 7): Chance[] {
  const known = new Map(fit.drivers.map((d) => [d.name, d]));
  const field = (entrants ?? fit.drivers.filter((d) => d.last >= fit.races - 5).map((d) => d.name)).map(
    (name) => known.get(name) ?? { name, team: "", rating: 0, sd: fit.noise / Math.sqrt(PRIOR), dnfRate: fit.dnfRate },
  );
  const D = field.length;
  const R = rng(seed);
  const perf = new Float64Array(D);
  const idx = Array.from({ length: D }, (_, i) => i);
  const win = new Array<number>(D).fill(0);
  const pod = new Array<number>(D).fill(0);
  const top = new Array<number>(D).fill(0);
  const exp = new Array<number>(D).fill(0);
  for (let s = 0; s < n; s++) {
    for (let i = 0; i < D; i++) {
      const f = field[i];
      perf[i] = R.uniform() < f.dnfRate ? -1e9 + R.uniform() : f.rating + f.sd * R.normal() + fit.noise * R.normal();
    }
    idx.sort((a, b) => perf[b] - perf[a]);
    idx.forEach((i, k) => {
      if (k === 0) win[i] += 1;
      if (k < 3) pod[i] += 1;
      if (k < 10) top[i] += 1;
      exp[i] += k + 1;
    });
  }
  return field
    .map((f, i) => ({ name: f.name, team: "team" in f ? f.team : "", win: win[i] / n, podium: pod[i] / n, top10: top[i] / n, expected: exp[i] / n }))
    .sort((a, b) => b.win - a.win || a.expected - b.expected);
}

export type Calibration = {
  races: number; // races scored
  warmup: number;
  brier: Record<"model" | "recent" | "uniform", { win: number; podium: number }>;
  favouriteWon: number;
  bins: { pred: number; obs: number; n: number }[]; // win and podium forecasts pooled, 10% bins
};

/**
 * Time-honest check: every race after the warm-up is forecast from earlier races only, for the drivers who
 * actually started it, then scored. Rivals: each driver's past win/podium rate, and every driver equal.
 */
export function calibrate(rows: ResultRow[], warmup = 4, n = 4000): Calibration {
  const races = Math.max(...rows.map((r) => r.order)) + 1;
  if (races <= warmup) throw new Error(`Need more than ${warmup} races to check the forecasts.`);
  const sq = { model: { win: 0, podium: 0 }, recent: { win: 0, podium: 0 }, uniform: { win: 0, podium: 0 } };
  let cnt = 0;
  let favWon = 0;
  const bins = Array.from({ length: 10 }, () => ({ p: 0, o: 0, n: 0 }));
  for (let o = warmup; o < races; o++) {
    const past = rows.filter((r) => r.order < o);
    const race = rows.filter((r) => r.order === o);
    const fit = fitLeague(past);
    const fc = new Map(forecastRace(fit, race.map((r) => r.driver), n, o + 1).map((c) => [c.name, c]));
    const D = race.length;
    const hist = new Map(fit.drivers.map((d) => [d.name, d]));
    // recent-results rival, smoothed toward an equal share and scaled to the right total
    const rate = (k: number) => {
      const raw = race.map((r) => {
        const d = hist.get(r.driver);
        return ((k === 1 ? d?.wins : d?.podiums) ?? 0) / ((d?.starts ?? 0) + 1) + k / D / ((d?.starts ?? 0) + 1);
      });
      const s = raw.reduce((a, b) => a + b, 0);
      return raw.map((x) => Math.min(1, (x * k) / s));
    };
    const rw = rate(1);
    const rp = rate(3);
    const fav = [...fc.values()].sort((a, b) => b.win - a.win)[0];
    race.forEach((r, i) => {
      const won = !r.dnf && r.position === 1 ? 1 : 0;
      const podium = !r.dnf && r.position != null && r.position <= 3 ? 1 : 0;
      const c = fc.get(r.driver)!;
      sq.model.win += (c.win - won) ** 2;
      sq.model.podium += (c.podium - podium) ** 2;
      sq.recent.win += (rw[i] - won) ** 2;
      sq.recent.podium += (rp[i] - podium) ** 2;
      sq.uniform.win += (1 / D - won) ** 2;
      sq.uniform.podium += (Math.min(1, 3 / D) - podium) ** 2;
      for (const [p, y] of [[c.win, won], [c.podium, podium]]) {
        const b = bins[Math.min(9, Math.floor(p * 10))];
        b.p += p;
        b.o += y;
        b.n += 1;
      }
      if (r.driver === fav.name) favWon += won;
      cnt += 1;
    });
  }
  const avg = (x: { win: number; podium: number }) => ({ win: x.win / cnt, podium: x.podium / cnt });
  return {
    races: races - warmup,
    warmup,
    brier: { model: avg(sq.model), recent: avg(sq.recent), uniform: avg(sq.uniform) },
    favouriteWon: favWon / (races - warmup),
    bins: bins.filter((b) => b.n).map((b) => ({ pred: b.p / b.n, obs: b.o / b.n, n: b.n })),
  };
}

/**
 * The simulator's parameters with a league's own retirement and caution rates. Retirements already include
 * crashes, and crashes already bring out some cautions, so only the remainder becomes failures and background cautions.
 */
export function withLeagueRates(p: SimParams, rates: { dnfRate: number | null; cautionsPerRace: number | null }, totalLaps: number): SimParams {
  const out = { ...p };
  const cars = p.pace.length;
  const crashed = (h: number) => 1 - (1 - Math.min(1, h * p.lap1CrashFactor)) * (1 - h) ** (totalLaps - 1);
  if (rates.dnfRate != null) {
    const dnf = Math.min(0.9, rates.dnfRate);
    const crash = crashed(p.crashHazard);
    if (crash > dnf) out.crashHazard = (p.crashHazard * dnf) / crash; // a calmer league than the default
    const rest = Math.max(0, 1 - (1 - dnf) / (1 - crashed(out.crashHazard)));
    out.mechHazard = p.mechHazard.map(() => 1 - (1 - rest) ** (1 / totalLaps));
  }
  if (rates.cautionsPerRace != null) {
    const fromCrashes = cars * crashed(out.crashHazard) * (p.crashToSc + p.crashToVsc);
    const scale = Math.min(1, rates.cautionsPerRace / Math.max(fromCrashes, 1e-9));
    out.crashToSc = p.crashToSc * scale;
    out.crashToVsc = p.crashToVsc * scale;
    const perLap = Math.max(0, rates.cautionsPerRace - fromCrashes) / totalLaps;
    const scShare = p.backgroundSc / (p.backgroundSc + p.backgroundVsc || 1);
    out.backgroundSc = Math.min(0.5, perLap * scShare);
    out.backgroundVsc = Math.min(0.5, perLap * (1 - scShare));
  }
  return out;
}

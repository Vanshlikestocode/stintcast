// "Bring your race" on the sample (British GP 2026, first 30 laps): parse, estimate, simulate.
// Run: node --experimental-strip-types src/lib/byor.test.ts
import { readFileSync } from "node:fs";
import { estimate, parseCsv } from "./byor.ts";
import { simulate, type SimParams } from "./sim.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const defaults: SimParams = JSON.parse(read("../../public/byor/defaults.json"));
const rows = parseCsv(read("../../public/byor/sample.csv"));
const e = estimate(rows, 52, defaults);
const ok = (c: boolean, m: string) => {
  if (!c) throw new Error(m);
};

ok(e.drivers.length === 22 && e.lap === 30, "22 drivers after 30 laps");
const finished30 = new Set(rows.filter((r) => r.lap >= 29).map((r) => r.driver));
ok(e.notes.retired.length === e.drivers.length - finished30.size, `retirements match the file, got ${e.notes.retired}`);
ok(e.params.pace.every(Number.isFinite) && e.state.gap.every(Number.isFinite), "finite pace and gaps");
ok(e.notes.pitLossFrom === "your data" && e.notes.pitLoss > 15 && e.notes.pitLoss < 35, `pit loss from the file, got ${e.notes.pitLoss}`);
// the running order from gaps matches the file's lap-30 positions
const p30 = new Map(rows.filter((r) => r.lap === 30).map((r) => [r.driver, r.position]));
const byGap = e.state.drivers.filter((_, i) => e.state.alive[i]).sort((a, b) => e.state.gap[e.state.drivers.indexOf(a)] - e.state.gap[e.state.drivers.indexOf(b)]);
ok(p30.get(byGap[0]) === 1 && p30.get(byGap[1]) === 2, `leader from gaps ${byGap[0]}, ${byGap[1]}`);
const r = simulate(e.state, e.params, 4000, 5);
const sum = r.win.reduce((a, b) => a + b, 0);
ok(Math.abs(sum - 1) < 1e-9, "win chances sum to 1");
ok(e.notes.retired.every((c) => r.win[e.state.drivers.indexOf(c)] === 0), "retired cars can't win");
// the full engine's replay of this race at lap 30 (public/replays/2026-09.json): LEC 60%, ANT 37%. ANT leads but
// still has to stop, so the lighter browser estimate must make the same call: LEC favourite, ANT next.
const top = e.state.drivers.map((d, i) => [d, r.win[i]] as const).sort((a, b) => b[1] - a[1]);
ok(top[0][0] === "LEC" && top[1][0] === "ANT", `favourites ${top.slice(0, 3).map((x) => x.join(" "))}`);

// bad input is reported, not crashed on
for (const [bad, want] of [
  ["driver,lap\nA,1", "lap_time"],
  ["driver,lap,lap_time\nA,1,abc", "Row 2"],
  ["driver,lap,lap_time\nA,1,90", "two drivers"],
] as const) {
  try {
    parseCsv(bad);
    throw new Error(`accepted bad input: ${bad}`);
  } catch (err) {
    ok((err as Error).message.includes(want), `message for ${JSON.stringify(bad)}: ${(err as Error).message}`);
  }
}
ok(parseCsv("driver;lap;lap_time\nA;1;1:31,500\nB;1;92").map((x) => x.time).join() === "91.5,92", "m:ss and ; separated files");
console.log(`byor ok: ${top[0][0]} ${(top[0][1] * 100).toFixed(0)}%, ${top[1][0]} ${(top[1][1] * 100).toFixed(0)}% to win, pit loss ${e.notes.pitLoss.toFixed(1)} s from ${e.notes.pitLossFrom}`);

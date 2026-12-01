// Parity: the browser qualifying model must agree with the published Python forecast.
// Run: node --experimental-strip-types src/lib/quali.test.ts
import { readFileSync } from "node:fs";
import { aheadOf, simulateQuali, sumTo } from "./quali.ts";

type D = { code: string; form: number; quali: { pole: number; q3: number; q1out: number; formSd: number } };
const up: { drivers: D[]; q2Size: number; qualiLuck: number } = JSON.parse(readFileSync(new URL("../../public/upcoming.json", import.meta.url), "utf8"));
const TOL = 0.025; // two independent Monte Carlo estimates (20k Python, 20k here)

const r = simulateQuali(up.drivers.map((d) => d.form), up.drivers.map((d) => d.quali.formSd), up.qualiLuck, 20000, 11);
let worst = 0;
up.drivers.forEach((d, i) => {
  const ts = { pole: r.probs[i][0], q3: sumTo(r.probs[i], 0, 10), q1out: sumTo(r.probs[i], up.q2Size, up.drivers.length) };
  for (const k of ["pole", "q3", "q1out"] as const) {
    const diff = Math.abs(ts[k] - d.quali[k]);
    worst = Math.max(worst, diff);
    if (diff > TOL) throw new Error(`${d.code} ${k}: python ${d.quali[k]} vs ts ${ts[k].toFixed(4)}`);
  }
});
// every draw is a full ranking
r.probs.forEach((p) => {
  if (Math.abs(sumTo(p, 0, p.length) - 1) > 1e-9) throw new Error("probabilities don't sum to 1");
});
const h = aheadOf(r, 0, 1);
if (Math.abs(h + aheadOf(r, 1, 0) - 1) > 1e-9) throw new Error("head-to-head not complementary");
// more pace moves a driver up
const faster = simulateQuali(up.drivers.map((d, i) => d.form - (i === 10 ? 0.4 : 0)), up.drivers.map((d) => d.quali.formSd), up.qualiLuck, 20000, 11);
if (!(sumTo(faster.probs[10], 0, 10) > sumTo(r.probs[10], 0, 10) + 0.1)) throw new Error("finding 0.4 s should lift Q3 chances");
console.log(`quali parity ok: worst gap ${worst.toFixed(4)} over ${up.drivers.length} drivers`);

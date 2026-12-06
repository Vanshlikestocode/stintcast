// League import, fit, forecast and calibration on the demo league (2026 F1 results exported as a league CSV).
// Run: node --experimental-strip-types src/lib/league.test.ts
import { readFileSync } from "node:fs";
import { calibrate, fitLeague, forecastRace, parseResults, withLeagueRates } from "./league.ts";
import { simulate, type SimParams } from "./sim.ts";

const ok = (c: boolean, m: string) => {
  if (!c) throw new Error(m);
};
const demo = parseResults(readFileSync(new URL("../../public/league/demo-results.csv", import.meta.url), "utf8"));
ok(demo.races.length === 22 && demo.drivers === 25, `22 races, 25 drivers; got ${demo.races.length}, ${demo.drivers}`);
ok(demo.mapped.position === "position" && demo.mapped.driver === "driver" && demo.mapped.cautions === "cautions", JSON.stringify(demo.mapped));
ok(demo.mapped.race === "round" && demo.mapped.raceName === "race", "round is the key, race is the name");

const fit = fitLeague(demo.rows);
ok(Math.abs(fit.dnfRate - 0.196) < 0.01, `dnf rate ${fit.dnfRate}`);
ok(Math.abs((fit.cautionsPerRace ?? 0) - 1.864) < 0.01, `cautions ${fit.cautionsPerRace}`);
ok(fit.drivers.every((d) => Number.isFinite(d.rating) && d.sd > 0), "finite ratings");
const winners = new Set(demo.rows.filter((r) => r.position === 1 && !r.dnf).map((r) => r.driver));
ok(winners.has(fit.drivers[0].name), `strongest driver ${fit.drivers[0].name} has won a race`);

const fc = forecastRace(fit, undefined, 20000);
const sum = (k: "win" | "podium" | "top10") => fc.reduce((a, c) => a + c[k], 0);
ok(Math.abs(sum("win") - 1) < 1e-9 && Math.abs(sum("podium") - 3) < 1e-9 && Math.abs(sum("top10") - 10) < 1e-9, "chances add up");
ok(fc[0].win > 2 / fc.length, "the favourite is better than an equal share");

const cal = calibrate(demo.rows);
ok(cal.races === 18, `18 races scored after a 4-race warm-up, got ${cal.races}`);
ok(cal.brier.model.win < cal.brier.uniform.win && cal.brier.model.podium < cal.brier.uniform.podium, "beats every driver equal");
// the simulator retires cars at the league's own rate, not at the default rate plus the league's
const defaults: SimParams = JSON.parse(readFileSync(new URL("../../public/byor/defaults.json", import.meta.url), "utf8"));
const D = 20;
const rep = (x: number) => new Array<number>(D).fill(x);
const base: SimParams = { ...defaults, pace: rep(90), paceSd: rep(0.1), noiseSd: rep(0.5), mechHazard: rep(defaults.mechHazard[0]) };
const state = { drivers: rep(0).map((_, i) => `d${i}`), lap: 0, totalLaps: 50, gap: rep(0).map((_, i) => i * 0.25), compound: rep(1), tyreAge: rep(0), stops: rep(0), used: rep(0).map(() => [false, true, false, false, false]), alive: new Array(D).fill(true), track: 0, trackLapsLeft: 0, raining: false };
for (const dnf of [0.04, fit.dnfRate, 0.35]) {
  const sim = simulate(state, withLeagueRates(base, { dnfRate: dnf, cautionsPerRace: fit.cautionsPerRace }, 50), 1500, 3);
  const got = sim.dnf.reduce((a, x) => a + x, 0) / D;
  ok(Math.abs(got - dnf) < 0.02, `league retires ${dnf.toFixed(3)} of starts, simulator ${got.toFixed(3)}`);
}

// other spellings, semicolons, quoted names with separators, iRacing-style status and incidents, no round numbers
const alt = parseResults(
  'Event;Pos;"Name";Team;Status;Inc;Cautions\n' +
    'Spa;1;"Doe; Jane";Red;Running;2;3\nSpa;2;Kim;Blue;Disconnected;8;3\nSpa;3;"Li ""Ace""";Red;Running;0;3\n' +
    'Monza;1;Kim;Blue;Running;1;1\nMonza;2;"Doe; Jane";Red;Running;4;1\nMonza;3;"Li ""Ace""";Red;Running;0;1\n',
);
ok(alt.races.join() === "Spa,Monza" && alt.drivers === 3, `alt races ${alt.races}`);
ok(alt.rows[1].dnf && !alt.rows[0].dnf && alt.rows[0].driver === "Doe; Jane" && alt.rows[2].driver === 'Li "Ace"', "quotes and status");
ok(alt.mapped.incidents === "Inc" && fitLeague(alt.rows).incidentsPerStart === 2.5, "incidents per start");
for (const [bad, want] of [
  ["round,pos\n1,1\n1,2\n", "No driver column"],
  ["driver,pos\nA,1\nB,2\n", "No race column"],
  ["round,driver,pos\n1,A,1\n1,B,2\n", "at least two races"],
  ["round,driver,pos\n1,A,x\n2,B,2\n", "isn't a number"],
] as const) {
  try {
    parseResults(bad);
    throw new Error(`accepted: ${bad}`);
  } catch (e) {
    ok((e as Error).message.includes(want), `${want}: got ${(e as Error).message}`);
  }
}
console.log(
  `league ok: ${fit.drivers[0].name} strongest; next race ${fc[0].name} ${(fc[0].win * 100).toFixed(0)}%; ` +
    `win Brier ${cal.brier.model.win.toFixed(4)} vs recent ${cal.brier.recent.win.toFixed(4)} vs equal ${cal.brier.uniform.win.toFixed(4)}; ` +
    `podium ${cal.brier.model.podium.toFixed(4)} vs ${cal.brier.recent.podium.toFixed(4)} vs ${cal.brier.uniform.podium.toFixed(4)}; favourite won ${(cal.favouriteWon * 100).toFixed(0)}%`,
);

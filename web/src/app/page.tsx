import Link from "next/link";
import { loadPublicJson as load } from "@/lib/data";
import { HeroReplay } from "@/components/HeroReplay";
import { Icon } from "@/components/icons";
import { BarRace, Count, FuturesBurst, Hazard, OddsTape, Reveal } from "@/components/landing/Motion";
import { SiteFooter, SiteNav } from "@/components/SiteNav";
import Magnet from "@/components/reactbits/Magnet";
import type { Upcoming } from "@/components/Upcoming";

type Row = { checkpoint: number; event: string; blend_brier: number; engine_brier: number; history_brier: number };
type Scorecard = { n_races: number; by_checkpoint: Row[] };
type Circuit = { safetyCars: number; vscs: number; pitLoss: number; crashChance: number; failuresExpected: number; rainChance: number; passDelta: number; racesHere: number };

const title = (circuit: string) => circuit.replaceAll("_", " ").replace(/\b\w/g, (m) => m.toUpperCase());

export default async function Home() {
  const score = await load<Scorecard>("scorecard.json");
  const next = await load<Upcoming & { circuit?: Circuit }>("upcoming.json");
  const index = (await load<Record<string, { name: string }>>("replays/index.json")) ?? {};
  const latest = Object.keys(index).sort().reverse()[0] ?? "2026-23";
  const gain = (c: number, e: string) => {
    const r = score?.by_checkpoint.find((x) => x.checkpoint === c && x.event === e);
    return r ? Math.round((1 - r.blend_brier / r.history_brier) * 100) : 0;
  };
  const c = next?.circuit;

  return (
    <main className="overflow-x-clip">
      <div className="pitboard">
        <div className="mx-auto max-w-[1320px] px-5 md:px-10">
          <SiteNav latest={latest} />
          <section className="grid items-center gap-12 pb-16 pt-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pt-14" aria-labelledby="hero-title">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-3 py-1 text-sm text-muted">
                <Icon name="flag" className="h-4 w-4 text-flood" /> Race strategy engine
              </p>
              <h1 id="hero-title" className="w-wide mt-5 text-[clamp(2.6rem,5.6vw,5rem)] font-black leading-[0.98] tracking-tight">
                {"Every way this race could still go.".split(" ").map((w, i) => (
                  <span key={i}>
                    <span className="word-in" style={{ animationDelay: `${120 + i * 70}ms` }}>
                      {w}
                    </span>{" "}
                  </span>
                ))}
              </h1>
              <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-muted">
                On every lap, Stintcast plays the rest of the race out thousands of times: pit stops, safety cars, crashes, failures, rain and
                traffic. It tells you who is likely to win, what would change that, and how often it has been right.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Magnet padding={50} magnetStrength={5} maxOffset={8}>
                  <Link href={`/race/${latest}`} className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-flood px-6 font-bold text-ink transition hover:brightness-110">
                    <Icon name="futures" className="h-5 w-5" /> Open the live explorer
                  </Link>
                </Magnet>
                <Link href="/league" className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-edge px-6 font-bold hover:border-flood">
                  <Icon name="flag" className="h-5 w-5 text-flood" /> Race night for leagues
                </Link>
              </div>
            </div>
            <HeroReplay raceKey={latest} />
          </section>
        </div>
      </div>

      {next && <OddsTape items={next.drivers.slice(0, 12).map((d) => ({ code: d.code, win: d.win }))} />}

      <div className="mx-auto max-w-[1320px] px-5 md:px-10">
        <section className="grid items-center gap-10 py-24 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]" aria-labelledby="futures-title">
          <Reveal>
            <Icon name="futures" draw className="h-10 w-10 text-flood" />
            <h2 id="futures-title" className="w-wide mt-4 text-4xl font-black tracking-tight">
              <Count to={10000} /> futures, every lap.
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted">
              Each future is a complete race from now to the flag, with its own strategy calls, incidents and weather. Where they agree,
              the forecast is confident. Where they spread out, the race is still open, and Stintcast shows you why.
            </p>
          </Reveal>
          <Reveal delay={0.1} className="panel asphalt p-4">
            <FuturesBurst />
          </Reveal>
        </section>

        {c && next && (
          <section className="py-16" aria-labelledby="hazard-title">
            <Reveal>
              <h2 id="hazard-title" className="w-wide max-w-3xl text-4xl font-black tracking-tight">Everything that can happen at {title(next.race.circuit)}</h2>
              <p className="mt-3 max-w-2xl text-muted">
                Per race, learned from {c.racesHere} earlier races here and every race since 2019. These are the odds the simulation plays with.
              </p>
            </Reveal>
            <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              <Hazard icon="safetyCar" value={<Count to={c.safetyCars + c.vscs} decimals={2} />} label="Safety cars and VSCs" note={`${c.safetyCars.toFixed(2)} full and ${c.vscs.toFixed(2)} virtual, on average`} />
              <Hazard icon="pit" value={<Count to={c.pitLoss} decimals={1} suffix=" s" />} label="Lost in the pit lane" note="Roughly halved when a stop is made under a safety car" />
              <Hazard icon="crash" value={<Count to={c.crashChance * 100} suffix="%" />} label="At least one crash" note="Each crash can bring out a safety car or VSC" />
              <Hazard icon="failure" value={<Count to={c.failuresExpected} decimals={1} />} label="Mechanical retirements expected" note="From each team's reliability over the last twelve months" />
              <Hazard icon="rain" value={<Count to={c.rainChance * 100} decimals={1} suffix="%" />} label="Rain arriving mid-race" note="In a race that starts dry" />
              <Hazard icon="overtake" value={<Count to={c.passDelta} decimals={2} suffix=" s" />} label="Pace needed to pass" note="Per lap, for an even chance of getting by" />
            </div>
          </section>
        )}

        {next && (
          <section className="grid gap-10 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]" aria-labelledby="next-title">
            <Reveal>
              <Icon name="podium" draw className="h-10 w-10 text-flood" />
              <h2 id="next-title" className="w-wide mt-4 text-4xl font-black tracking-tight">Who wins the {next.race.name}?</h2>
              <p className="mt-4 text-muted">
                Pole, Q3 and the win, {next.stage === "projected" ? "projected" : `forecast ${next.stage}`} from {next.futures.toLocaleString()} simulated weekends using each driver&apos;s
                recent pace. It updates after qualifying and on every lap of the race.
              </p>
              <Link href="/next" className="mt-6 inline-flex min-h-11 items-center gap-2 font-bold text-flood hover:underline">
                Qualifying knockout, what-ifs and method
              </Link>
              <Link href="/next#season-title" className="mt-1 flex min-h-11 items-center gap-2 font-bold text-muted hover:text-fg hover:underline">
                Or look ahead to any 2027 race
              </Link>
            </Reveal>
            <Reveal delay={0.1} className="panel p-5">
              <BarRace rows={next.drivers.slice(0, 8)} />
            </Reveal>
          </section>
        )}

        {score && (
          <section className="py-20" aria-labelledby="proof-title">
            <Reveal>
              <h2 id="proof-title" className="w-wide max-w-3xl text-4xl font-black tracking-tight">Forecasts you can check.</h2>
              <p className="mt-3 max-w-2xl text-muted">
                Every race since 2023 replayed lap by lap with only what was known at that moment, then scored against what happened and
                against a strong rule of thumb: how often the car in that position usually wins.
              </p>
            </Reveal>
            <dl className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3">
              {[
                { v: score.n_races, s: "", label: "races replayed and scored" },
                { v: gain(0.5, "win"), s: "%", label: "less winner-forecast error at half distance than the rule of thumb" },
                { v: gain(0.75, "win"), s: "%", label: "less winner-forecast error with a quarter of the race to go" },
              ].map((x) => (
                <div key={x.label} className="flex flex-col-reverse bg-surface p-6">
                  <dt className="mt-2 text-sm text-muted">{x.label}</dt>
                  <dd className="w-wide text-5xl font-black text-flood">
                    <Count to={x.v} suffix={x.s} />
                  </dd>
                </div>
              ))}
            </dl>
            <Link href="/scorecard" className="mt-5 inline-flex min-h-11 items-center gap-2 font-bold text-flood hover:underline">
              Full scorecard, misses included
            </Link>
          </section>
        )}

        <section className="py-20" aria-labelledby="teams-title">
          <Reveal className="panel pitboard overflow-hidden p-8 md:p-12">
            <div className="grid gap-10 lg:grid-cols-2">
              <div>
                <Icon name="lock" draw className="h-10 w-10 text-flood" />
                <h2 id="teams-title" className="w-wide mt-4 text-4xl font-black tracking-tight">Put the odds on your race-night stream.</h2>
                <p className="mt-4 text-lg text-muted">
                  Drop in your league&apos;s results from Racey, PitBot or a spreadsheet. Get a stream overlay and Discord cards with live
                  chances fitted to your own drivers, retirements and cautions, checked against your own past races.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
                  <Link href="/league" className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-flood px-6 font-bold text-ink hover:brightness-110">
                    <Icon name="flag" className="h-5 w-5" /> Set up race night
                  </Link>
                  <Link href="/teams" className="inline-flex min-h-11 items-center font-bold hover:underline">
                    Or bring one race&apos;s timing file
                  </Link>
                </div>
              </div>
              <ul className="space-y-5 self-center">
                {[
                  { icon: "flag" as const, t: "Sim-racing leagues and streamers", d: "Win chances and pit calls on screen, a card in Discord before every race." },
                  { icon: "timer" as const, t: "Club, GT and endurance teams", d: "A strategy call when nobody on the pit wall is free to make one." },
                  { icon: "podium" as const, t: "Commentators and creators", d: "Live chances and the story behind them, for any series you cover." },
                ].map((x) => (
                  <li key={x.t} className="flex gap-4">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-ink/60 text-flood">
                      <Icon name={x.icon} className="h-6 w-6" />
                    </span>
                    <span>
                      <span className="block font-bold">{x.t}</span>
                      <span className="text-sm text-muted">{x.d}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </section>
      </div>
      <SiteFooter />
    </main>
  );
}

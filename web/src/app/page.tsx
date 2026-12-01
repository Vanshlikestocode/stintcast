import Link from "next/link";
import { loadPublicJson as load } from "@/lib/data";
import { HeroReplay } from "@/components/HeroReplay";
import { UpcomingHeader, UpcomingTable, type Upcoming } from "@/components/Upcoming";

type Row = { checkpoint: number; event: string; blend_brier?: number; engine_brier: number; history_brier: number; order_brier: number; engine_logloss: number; history_logloss: number };
type Scorecard = { n_races: number; by_checkpoint: Row[]; generated: string };

const HERO_RACE = "2026-01";

export default async function Home() {
  const score = await load<Scorecard>("scorecard.json");
  const next = await load<Upcoming>("upcoming.json");
  const index = (await load<Record<string, { name: string }>>("replays/index.json")) ?? {};
  const latest = Object.keys(index).sort().reverse();
  const mid = score?.by_checkpoint.filter((r) => r.checkpoint === 0.5) ?? [];
  const win = mid.find((r) => r.event === "win");
  const podium = mid.find((r) => r.event === "podium");

  return (
    <main className="mx-auto max-w-[1280px] px-5 md:px-10">
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-0 border-b border-ink py-2 text-sm [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center" aria-label="Main">
        <Link href="/" className="w-wide text-base font-bold tracking-tight">Stintcast</Link>
        <Link href={`/race/${latest[0] ?? HERO_RACE}`} className="ml-auto hover:underline">Explorer</Link>
        {next && <Link href="/next" className="hover:underline">Next race</Link>}
        <Link href="/scorecard" className="hover:underline">Scorecard</Link>
        <a href="#how" className="hover:underline">How it works</a>
      </nav>

      <section className="grid items-center gap-10 py-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-16">
        <div>
          <h1 className="w-wide text-[clamp(2.4rem,5vw,4.2rem)] font-extrabold leading-[1.02] tracking-tight text-balance">
            Every way this race could still go.
          </h1>
          <p className="mt-5 max-w-[34rem] text-lg leading-relaxed text-graphite">
            On every lap, Stintcast plays the rest of the race out ten thousand times: pit stops, safety cars, crashes, failures, rain,
            traffic. Then it tells you who is likely to win, and which events would change that.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={`/race/${latest[0] ?? HERO_RACE}`} className="rounded-[4px] bg-ink px-5 py-3 font-semibold text-sheet hover:bg-graphite">
              Open the explorer
            </Link>
            <Link href="/scorecard" className="rounded-[4px] border border-ink px-5 py-3 font-semibold hover:bg-sheet">
              See how accurate it is
            </Link>
          </div>
        </div>
        <HeroReplay raceKey={HERO_RACE} />
      </section>

      {next && (
        <section className="border-t border-ink py-12" aria-labelledby="next-title">
          <h2 id="next-title" className="w-wide text-2xl font-bold tracking-tight">Next race: {next.race.name}</h2>
          <div className="mt-2 max-w-3xl">
            <UpcomingHeader data={next} />
          </div>
          <div className="mt-6">
            <UpcomingTable data={next} limit={6} />
          </div>
          <Link href="/next" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">All drivers and how the forecast is made</Link>
        </section>
      )}

      <section className="border-t border-ink py-12" aria-labelledby="proof">
        <h2 id="proof" className="w-wide text-2xl font-bold tracking-tight">Forecasts you can check</h2>
        <p className="mt-2 max-w-3xl text-graphite">
          Every race since 2023 was predicted lap by lap using only what was known at that moment and only earlier races to learn from,
          then scored against what actually happened.
        </p>
        {score && win && podium ? (
          <dl className="mt-8 grid gap-px overflow-hidden rounded-[6px] border border-edge bg-rule sm:grid-cols-3">
            <div className="bg-sheet p-5">
              <dt className="text-sm text-pencil">Races replayed and scored</dt>
              <dd className="w-wide mt-1 text-4xl font-bold">{score.n_races}</dd>
            </div>
            <div className="bg-sheet p-5">
              <dt className="text-sm text-pencil">Winner forecast error at half distance (Brier, lower is better)</dt>
              <dd className="w-wide mt-1 text-4xl font-bold">{(win.blend_brier ?? win.engine_brier).toFixed(3)}</dd>
              <dd className="mt-1 text-sm text-graphite">vs {win.history_brier.toFixed(3)} for &ldquo;what usually happens from this position&rdquo;</dd>
            </div>
            <div className="bg-sheet p-5">
              <dt className="text-sm text-pencil">Podium forecast error at half distance</dt>
              <dd className="w-wide mt-1 text-4xl font-bold">{(podium.blend_brier ?? podium.engine_brier).toFixed(3)}</dd>
              <dd className="mt-1 text-sm text-graphite">vs {podium.history_brier.toFixed(3)} for the same baseline</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-6 text-pencil">The backtest is running; results appear here when it finishes.</p>
        )}
        <Link href="/scorecard" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Full scorecard, misses included</Link>
      </section>

      <section id="how" className="border-t border-ink py-12" aria-labelledby="how-title">
        <h2 id="how-title" className="w-wide text-2xl font-bold tracking-tight">How it works</h2>
        <ol className="mt-8 grid gap-0 border-l border-ink md:grid-cols-4 md:border-l-0 md:border-t">
          {[
            ["Read the race", "Lap times, tyres, pit stops, flags and weather from public timing data, up to the current lap."],
            ["Learn from history", "Pace and tyre wear per car, pit-lane loss, safety-car and crash rates per circuit, failure rates per team, how rivals decide to pit, how hard it is to pass. Only from earlier races."],
            ["Play the race out", "Ten thousand complete futures from this lap, each with its own incidents, weather, strategy calls and traffic."],
            ["Explain it", "Chances for every driver, the events that would swing them, the likely storylines, and pit-now-or-later comparisons."],
          ].map(([t, d], i) => (
            <li key={t} className="relative py-4 pl-6 md:pl-0 md:pr-6 md:pt-6">
              <span className="absolute -left-[5px] top-6 h-2.5 w-2.5 rounded-full bg-ink md:-top-[5px] md:left-0" aria-hidden />
              <p className="text-sm text-pencil">Step {i + 1}</p>
              <h3 className="w-wide mt-1 text-lg font-bold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-graphite">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <footer className="border-t border-rule py-6 text-xs text-pencil">
        Timing data from Jolpica (Ergast successor) and OpenF1, used for analysis. Not affiliated with Formula 1, the FIA or any team.
      </footer>
    </main>
  );
}

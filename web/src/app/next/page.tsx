import Link from "next/link";
import { loadPublicJson } from "@/lib/data";
import { UpcomingHeader, UpcomingTable, type ForecastScore, type Upcoming } from "@/components/Upcoming";

export const metadata = { title: "Next race forecast · Stintcast" };

const EVENT: Record<string, string> = { win: "Winner", podium: "Podium", points: "Points" };

export default async function NextRace() {
  const data = await loadPublicJson<Upcoming>("upcoming.json");
  const score = await loadPublicJson<ForecastScore>("forecast-scorecard.json");
  return (
    <main className="mx-auto max-w-[1100px] px-5 pb-16 md:px-10">
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-0 border-b border-ink py-2 text-sm [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center" aria-label="Main">
        <Link href="/" className="w-wide text-base font-bold tracking-tight">Stintcast</Link>
        <span className="ml-auto font-semibold" aria-current="page">Next race</span>
        <Link href="/scorecard" className="hover:underline">Scorecard</Link>
      </nav>
      {!data ? (
        <p className="mt-16 text-pencil">No upcoming race forecast has been published yet.</p>
      ) : (
        <>
          <h1 className="w-wide mt-10 text-4xl font-extrabold tracking-tight">Who wins the {data.race.name}?</h1>
          <div className="mt-3 max-w-3xl">
            <UpcomingHeader data={data} />
          </div>
          <div className="mt-8">
            <UpcomingTable data={data} />
          </div>
          <section id="method" className="mt-12 grid gap-8 border-t border-ink pt-8 md:grid-cols-2" aria-labelledby="method-title">
            <div>
              <h2 id="method-title" className="w-wide text-xl font-bold">How this forecast is made</h2>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-graphite">
                <li>Each driver&apos;s recent pace is measured against the rest of the field on the same laps, in clean air, over their last races (newer races count more, team-mates inform each other).</li>
                <li>Each simulated weekend draws how fast every car really is this time, then runs qualifying from that.</li>
                <li>The race is played out with this circuit&apos;s learned safety-car, crash, failure, pit-loss, tyre-wear and overtaking rates.</li>
                <li>After qualifying the real grid replaces the simulated one; on race day the explorer updates every lap.</li>
              </ol>
            </div>
            <div>
              <h2 className="w-wide text-xl font-bold">How well it has done</h2>
              {score ? (
                <>
                  <p className="mt-3 text-sm text-graphite">
                    The same method, run before every race of 2024–2026 with only what was known then ({score.n_races} races). The
                    pre-qualifying favourite won {Math.round(score.favourite_won * 100)}% of them. Error (Brier, lower is better) against a
                    simple rival that counts each driver&apos;s wins, podiums and points finishes in their last five races:
                  </p>
                  <table className="timing mt-4 w-full text-sm">
                    <thead>
                      <tr><th scope="col">Forecast</th><th scope="col">Before qualifying</th><th scope="col">After qualifying</th><th scope="col">Recent results</th></tr>
                    </thead>
                    <tbody>
                      {score.by_event.map((r) => (
                        <tr key={r.event}>
                          <td>{EVENT[r.event]}</td>
                          <td className="font-semibold">{r.pre_brier.toFixed(4)}</td>
                          <td>{r.post_brier.toFixed(4)}</td>
                          <td>{r.recent_brier.toFixed(4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : (
                <p className="mt-3 text-sm text-pencil">The pre-race backtest is still running.</p>
              )}
            </div>
          </section>
          <p className="mt-8 text-xs text-pencil">Published {data.generated}. Not affiliated with Formula 1, the FIA or any team.</p>
        </>
      )}
    </main>
  );
}

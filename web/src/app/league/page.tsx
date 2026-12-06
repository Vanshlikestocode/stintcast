import { Icon } from "@/components/icons";
import { LeagueRoom } from "@/components/LeagueRoom";
import { SiteFooter, SiteNav } from "@/components/SiteNav";

export const metadata = { title: "Race night for sim-racing leagues: live chances on stream and Discord | Stintcast" };

const PLANS = [
  { name: "Free", price: "$0", items: ["The demo league and your own results", "Overlay, live overlay and Discord cards, with a small Stintcast mark", "Your league's own accuracy record"] },
  { name: "League Pro", price: "$6 a month", items: ["Everything in Free", "Your league saved, with links that update themselves", "Your colours and logo, no Stintcast mark"], soon: true },
];

export default function LeaguePage() {
  return (
    <main className="overflow-x-clip">
      <div className="pitboard">
        <div className="mx-auto max-w-[1320px] px-5 md:px-10">
          <SiteNav current="/league" />
          <header className="pb-12 pt-10">
            <h1 className="w-wide max-w-4xl text-[clamp(2.2rem,4.6vw,4rem)] font-black leading-[1.02] tracking-tight">Put the odds on your race-night stream.</h1>
            <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
              Live win and podium chances, pit calls and Discord cards, fitted to your league&apos;s own results, retirements and cautions. And a
              check of how they would have done on your past races.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="/overlay?race=2026-09" target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-flood px-6 font-bold text-ink">
                <Icon name="futures" className="h-5 w-5" /> See the overlay
              </a>
              <a href="#import" className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-edge px-6 font-bold">
                <Icon name="upload" className="h-5 w-5" /> Import your league
              </a>
            </div>
          </header>
        </div>
      </div>

      <div className="mx-auto max-w-[1320px] px-5 pb-20 pt-10 md:px-10">
        <p className="mb-8 max-w-3xl text-muted">
          This is a working demo: the demo league is the real 2026 Formula 1 season, exported as a league results file. Keep running protests,
          penalties and standings in Racey, PitBot or wherever you do now. Stintcast reads results as a CSV and shows which columns it matched.
        </p>
        <LeagueRoom />

        <section className="mt-20 border-t border-line pt-10" aria-labelledby="price-title">
          <h2 id="price-title" className="w-wide text-3xl font-black tracking-tight">Pricing</h2>
          <p className="mt-2 text-muted">League Pro isn&apos;t on sale yet. Everything on this page is free to use now.</p>
          <div className="mt-6 grid max-w-4xl gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2">
            {PLANS.map((p) => (
              <div key={p.name} className="bg-surface p-6">
                <h3 className="font-bold">
                  {p.name} {p.soon && <span className="ml-2 rounded bg-hivis px-2 py-0.5 text-sm">planned</span>}
                </h3>
                <p className="w-wide mt-1 text-3xl font-black">{p.price}</p>
                <ul className="mt-4 space-y-2 text-muted">
                  {p.items.map((x) => (
                    <li key={x} className="flex gap-3">
                      <Icon name="flag" className="mt-0.5 h-5 w-5 shrink-0 text-fg" /> {x}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
      <SiteFooter />
    </main>
  );
}

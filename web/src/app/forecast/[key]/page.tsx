import Link from "next/link";
import { notFound } from "next/navigation";
import { loadPublicJson } from "@/lib/data";
import { day, ForecastView } from "@/components/ForecastView";
import { SeasonPicker } from "@/components/SeasonPicker";
import type { ForecastScore, QualiScore, Season, Upcoming } from "@/components/Upcoming";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const m = /^(\d{4})-\d{2}$/.exec(key);
  const r = m ? (await loadPublicJson<Season>(`season/${m[1]}/index.json`))?.rounds.find((x) => x.key === key) : undefined;
  return { title: r ? `${r.name} ${m![1]} forecast: pole, Q3 and the win | Stintcast` : "Season forecast | Stintcast" };
}

export async function generateStaticParams() {
  const season = await loadPublicJson<Season>("season/2027/index.json");
  return (season?.rounds ?? []).map((r) => ({ key: r.key }));
}

// Params are awaited outside Suspense so unknown rounds get a real 404. Every listed round is prerendered by
// generateStaticParams, so blocking costs nothing for real pages.
export const instant = false;

export default async function ForecastPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const m = /^(\d{4})-\d{2}$/.exec(key); // the key becomes a file path: only known season rounds get through
  const season = m ? await loadPublicJson<Season>(`season/${m[1]}/index.json`) : null;
  const i = season?.rounds.findIndex((r) => r.key === key) ?? -1;
  if (!season || i < 0) notFound();
  const data = await loadPublicJson<Upcoming>(`season/${season.year}/${key}.json`);
  if (!data) notFound();
  const score = await loadPublicJson<ForecastScore>("forecast-scorecard.json");
  const quali = await loadPublicJson<QualiScore>("quali-scorecard.json");
  const r = season.rounds[i];
  const prev = season.rounds[i - 1];
  const next = season.rounds[i + 1];
  const here = data.circuit?.racesHere ?? 0;
  return (
    <ForecastView
      data={data}
      title={`${data.race.name} ${season.year}`}
      score={score}
      quali={quali}
      intro={
        <>
          <p>
            Round {r.round} of {season.rounds.length}. A projection, not a weekend forecast: it uses form as of {day(season.formAsOf)} and the
            line-up from the {season.lineUpFrom}, so driver moves and car changes over the winter are not in it. {data.racesAhead
              ? `It is ${data.racesAhead} race${data.racesAhead === 1 ? "" : "s"} after the next one, so every driver's pace is spread wider.`
              : "It is the next race, but a winter away."}
          </p>
          <p className="mt-3 text-base">
            {here > 1
              ? `Safety cars, pit loss, crashes and overtaking are learned from ${here} earlier races here.`
              : here === 1
                ? "There has been only one race here, so circuit rates lean on the league-wide averages."
                : "There has been no race here yet, so circuit rates are league-wide averages."}
          </p>
        </>
      }
      before={
        <nav aria-label="Rounds" className="mt-6 flex flex-wrap gap-3 text-sm">
          {prev && (
            <Link href={`/forecast/${prev.key}`} className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 hover:border-flood">
              Round {prev.round}: {prev.name.replace(" Grand Prix", "")}
            </Link>
          )}
          {next && (
            <Link href={`/forecast/${next.key}`} className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 hover:border-flood">
              Round {next.round}: {next.name.replace(" Grand Prix", "")}
            </Link>
          )}
          <Link href="/next" className="inline-flex min-h-11 items-center px-2 font-bold text-flood hover:underline">
            Back to the next race
          </Link>
        </nav>
      }
      after={<SeasonPicker season={season} current={key} />}
    />
  );
}

import { loadPublicJson } from "@/lib/data";
import { ForecastResult, type Result } from "@/components/ForecastResult";
import { ForecastView } from "@/components/ForecastView";
import { SeasonPicker } from "@/components/SeasonPicker";
import { SiteFooter, SiteNav } from "@/components/SiteNav";
import type { ForecastScore, QualiScore, Season, Upcoming } from "@/components/Upcoming";

export const metadata = { title: "Next race forecast: qualifying and race | Stintcast" };

export default async function NextRace() {
  const data = await loadPublicJson<Upcoming>("upcoming.json");
  const score = await loadPublicJson<ForecastScore>("forecast-scorecard.json");
  const quali = await loadPublicJson<QualiScore>("quali-scorecard.json");
  const result = await loadPublicJson<Result>("forecast-result.json");
  const season = await loadPublicJson<Season>("season/2027/index.json");
  if (!data)
    return (
      <main className="mx-auto max-w-[1320px] px-5 md:px-10">
        <SiteNav current="/next" />
        <p className="py-24 text-muted">No upcoming race forecast has been published yet.</p>
        <SiteFooter />
      </main>
    );
  return (
    <ForecastView
      data={data}
      title={`${data.race.name} ${data.race.date.slice(0, 4)}`}
      current="/next"
      score={score}
      quali={quali}
      intro={
        <p>
          Who takes pole, who makes Q3, who goes out in Q1, and who wins on Sunday. {data.stage === "projected" ? "Projected" : `Forecast ${data.stage}`} from{" "}
          {data.futures.toLocaleString()} simulated weekends, using each driver&apos;s recent pace and {data.historyRaces} races of history. Change a driver&apos;s pace to see the
          field re-sort.
          {data.stage === "projected" && ` It uses the line-up from the ${data.lineUpFrom}, so winter driver moves and car changes are not in it.`}
        </p>
      }
      before={result && <ForecastResult r={result} />}
      after={season && <SeasonPicker season={season} />}
    />
  );
}

export type UpcomingDriver = {
  id: string;
  code: string;
  team: string;
  win: number;
  podium: number;
  points: number;
  expectedGrid: number;
  form: number;
  grid: number | null;
  quali?: { pole: number; q3: number; q1out: number; expected: number; probs: number[]; formSd: number };
};

export type Upcoming = {
  race: { name: string; date: string; circuit: string; laps: number };
  stage: "before qualifying" | "after qualifying" | "projected";
  round?: number;
  sprint?: boolean;
  formAsOf?: string;
  lineUpFrom?: string;
  racesAhead?: number;
  circuit?: { racesHere: number };
  generated: string;
  historyRaces: number;
  futures: number;
  q2Size?: number;
  qualiLuck?: number;
  drivers: UpcomingDriver[];
};

export type ForecastScore = {
  n_races: number;
  favourite_won: number;
  by_event: { event: string; pre_brier: number; post_brier: number; recent_brier: number }[];
};

export type QualiScore = {
  n_races: number;
  favourite_pole: number;
  by_event: { event: string; model_brier: number; recent_brier: number }[];
};

export type SeasonRound = { key: string; round: number; name: string; date: string; circuit: string; sprint: boolean; racesHere: number; favourite: string; favouriteWin: number };
export type Season = { year: number; formAsOf: string; lineUpFrom: string; rounds: SeasonRound[] };

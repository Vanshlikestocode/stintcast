"use client";

import { useEffect, useState } from "react";
import { Explorer } from "./Explorer";
import type { Replay } from "@/lib/replay";

export function RaceLoader({ raceKey }: { raceKey: string }) {
  const [replay, setReplay] = useState<Replay | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/replays/${raceKey}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? "This race hasn't been simulated yet." : `Couldn't load the race (${r.status}).`))))
      .then((d) => live && setReplay(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [raceKey]);
  if (error) return <p role="alert" className="mx-auto max-w-xl px-6 py-24 text-center">{error}</p>;
  if (!replay) return <p className="mx-auto max-w-xl px-6 py-24 text-center text-pencil" aria-live="polite">Loading race…</p>;
  return <Explorer replay={replay} />;
}

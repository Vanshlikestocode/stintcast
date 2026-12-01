"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { pct } from "@/lib/replay";
import { Icon } from "./icons";
import type { Season } from "./Upcoming";

const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Every round of a future season, searchable; each opens its own qualifying and race forecast. */
export function SeasonPicker({ season, current }: { season: Season; current?: string }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const rounds = season.rounds.filter((r) => !needle || `${r.name} ${r.circuit.replaceAll("_", " ")} ${r.date} ${r.round}`.toLowerCase().includes(needle));
  const max = Math.max(...season.rounds.map((r) => r.favouriteWin));
  return (
    <section className="mt-20" aria-labelledby="season-title">
      <div className="flex flex-wrap items-end gap-4">
        <div className="mr-auto">
          <h2 id="season-title" className="w-wide text-3xl font-black tracking-tight">Look ahead: the {season.year} season</h2>
          <p className="mt-2 max-w-2xl text-muted">
            Pick any round for its qualifying knockout and race chances. These are projections from today&apos;s form, so the further away a
            race is, the more open it looks.
          </p>
        </div>
        <label className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-line bg-surface px-3 focus-within:border-flood sm:w-72">
          <Icon name="flag" className="h-4 w-4 shrink-0 text-faint" />
          <span className="sr-only">Find a race</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a race: Monaco, Silverstone, May"
            className="min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-faint"
          />
        </label>
      </div>
      <p className="sr-only" aria-live="polite">
        {rounds.length} of {season.rounds.length} races shown
      </p>
      <ol className="mt-6 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 xl:grid-cols-3">
        {rounds.map((r) => (
          <motion.li key={r.key} layout="position" transition={{ type: "spring", stiffness: 300, damping: 32 }} className="bg-surface">
            <Link
              href={`/forecast/${r.key}`}
              aria-current={current === r.key ? "page" : undefined}
              className={cn("group flex min-h-16 items-center gap-4 px-4 py-3 transition-colors hover:bg-raised", current === r.key && "bg-flood/[0.08]")}
            >
              <span className="w-cond w-8 text-right text-xl font-black text-faint group-hover:text-flood">{r.round}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{r.name.replace(" Grand Prix", "")}</span>
                <span className="text-sm text-muted">
                  {short(r.date)}
                  {r.sprint && <span className="ml-2 text-flood">Sprint</span>}
                </span>
              </span>
              <span className="w-24 text-right">
                <span className="w-cond block font-bold">
                  {r.favourite} {pct(r.favouriteWin)}
                </span>
                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-line" aria-hidden>
                  <span className="block h-full rounded-full bg-flood" style={{ width: `${(r.favouriteWin / max) * 100}%` }} />
                </span>
              </span>
            </Link>
          </motion.li>
        ))}
      </ol>
      {!rounds.length && <p className="mt-6 text-muted">No {season.year} race matches &ldquo;{q}&rdquo;.</p>}
    </section>
  );
}

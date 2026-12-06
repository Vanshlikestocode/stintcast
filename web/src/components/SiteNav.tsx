import Link from "next/link";
import { Icon } from "./icons";

const LINKS = [
  { href: "/next", label: "Next race" },
  { href: "/forecast/2027-01", label: "2027" },
  { href: "/scorecard", label: "Scorecard" },
  { href: "/league", label: "Leagues" },
  { href: "/teams", label: "For teams" },
];

export function SiteNav({ latest = "2026-23", current }: { latest?: string; current?: string }) {
  return (
    <nav aria-label="Main" className="flex flex-wrap items-center gap-x-6 gap-y-1 py-3 text-sm">
      <Link href="/" className="w-wide inline-flex min-h-11 items-center gap-2 text-base font-black tracking-tight">
        <Icon name="futures" className="h-6 w-6 text-flood" /> Stintcast
      </Link>
      <span className="-mx-5 flex w-[calc(100%+2.5rem)] items-center gap-x-5 overflow-x-auto whitespace-nowrap px-5 [scrollbar-width:none] sm:mx-0 sm:ml-auto sm:w-auto sm:gap-x-6 sm:overflow-visible sm:px-0">
        <Link href={`/race/${latest}`} className="inline-flex min-h-11 items-center text-muted hover:text-fg">
          Explorer
        </Link>
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={current === l.href ? "page" : undefined}
            className={current === l.href ? "inline-flex min-h-11 items-center font-bold text-flood" : "inline-flex min-h-11 items-center text-muted hover:text-fg"}
          >
            {l.label}
          </Link>
        ))}
      </span>
    </nav>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-4 px-5 py-8 text-sm text-faint md:px-10">
        <span className="w-wide inline-flex items-center gap-2 font-black text-fg">
          <Icon name="futures" className="h-5 w-5 text-flood" /> Stintcast
        </span>
        <span className="ml-auto">Timing data from Jolpica and OpenF1, used for analysis. Not affiliated with Formula 1, the FIA or any team.</span>
      </div>
    </footer>
  );
}

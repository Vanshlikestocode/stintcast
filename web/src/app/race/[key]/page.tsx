import { Suspense } from "react";
import { RaceLoader } from "@/components/RaceLoader";

// Params are read inside Suspense so the page shell can be prerendered (Next 16).
export default function RacePage({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Suspense fallback={<p className="mx-auto max-w-xl px-6 py-24 text-center text-pencil">Loading race…</p>}>
      <Race params={params} />
    </Suspense>
  );
}

async function Race({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return <RaceLoader raceKey={key} />;
}

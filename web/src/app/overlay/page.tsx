import { Suspense } from "react";
import { Overlay } from "@/components/Overlay";

export const metadata = { title: "Stream overlay | Stintcast", robots: { index: false } };

// The query string picks what to show, so it is read inside Suspense (Next 16 prerenders the shell).
export default function OverlayPage() {
  return (
    <Suspense fallback={null}>
      <Overlay />
    </Suspense>
  );
}

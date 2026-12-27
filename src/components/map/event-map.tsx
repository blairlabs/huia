import { Suspense, lazy, useCallback, useState } from "react";
import type { Coordinates } from "@/shared/coordinates";

const VenueMap = lazy(() =>
  import("@/components/map/venue-map").then((module) => ({ default: module.VenueMap })),
);

/** Share of the map that must be on screen before it downloads, so a sliver at the edge of the first screen doesn't count. */
const VISIBLE_SHARE = 0.25;

/** Renders a labelled map of an Event's Location, downloaded once enough of it scrolls into view and kept from then on. Until then it is a tab stop, so keyboard focus brings it into view too. */
export function EventMap({
  latitude,
  longitude,
  label,
  accentColor,
}: Coordinates & { label: string; accentColor?: string }) {
  const [seen, setSeen] = useState(false);

  const watchUntilSeen = useCallback((section: HTMLElement) => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.intersectionRatio >= VISIBLE_SHARE)) return;

        observer.disconnect();
        setSeen(true);
      },
      { threshold: VISIBLE_SHARE },
    );

    observer.observe(section);

    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={watchUntilSeen}
      tabIndex={seen ? -1 : 0}
      className="isolate h-72 w-full overflow-hidden rounded-xl border bg-muted"
      aria-label={`Map showing ${label}`}
    >
      {seen ? (
        <Suspense fallback={null}>
          <VenueMap point={{ latitude, longitude }} accentColor={accentColor} />
        </Suspense>
      ) : null}
    </section>
  );
}

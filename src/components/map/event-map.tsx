import { Suspense, lazy, useCallback, useState } from "react";
import type { Coordinates } from "@/shared/coordinates";

const VenueMap = lazy(() =>
  import("@/components/map/venue-map").then((module) => ({ default: module.VenueMap })),
);

/** Height of the public event page's sticky Register bar on a phone, which hides a map at the bottom of the screen. */
const REGISTER_BAR_HEIGHT = 70;

/** Renders a labelled map of an Event's Location, downloaded once it scrolls into view and kept from then on. Until then it is a tab stop, so keyboard focus brings it into view too. */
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
        if (!entries.some((entry) => entry.isIntersecting)) return;

        observer.disconnect();
        setSeen(true);
      },
      { rootMargin: `0px 0px -${REGISTER_BAR_HEIGHT}px` },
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

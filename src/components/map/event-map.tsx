import { Suspense, lazy } from "react";
import type { Coordinates } from "@/shared/coordinates";

const VenueMap = lazy(() =>
  import("@/components/map/venue-map").then((module) => ({ default: module.VenueMap })),
);

/** Lazy-loaded map displaying an Event's Location coordinates, with a muted placeholder while the map bundle loads. */
export function EventMap({
  latitude,
  longitude,
  label,
  accentColor,
}: Coordinates & { label: string; accentColor?: string }) {
  return (
    <div>
      <Suspense fallback={<div className="h-72 w-full rounded-xl border bg-muted" />}>
        <VenueMap
          point={{ latitude, longitude }}
          accentColor={accentColor}
          ariaLabel={`Map showing ${label}`}
        />
      </Suspense>
    </div>
  );
}

import { Suspense, lazy } from "react";
import type { Coordinates } from "@/shared/coordinates";
import { cn } from "@/lib/utils";

const VenueMap = lazy(() =>
  import("@/components/map/venue-map").then((module) => ({ default: module.VenueMap })),
);

type EventMapProps = Coordinates & {
  label: string;
  accentColor?: string;
  className?: string;
};

export function EventMap({ latitude, longitude, label, accentColor, className }: EventMapProps) {
  return (
    <div className={cn(className)}>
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

import { Suspense, lazy } from "react";
import type { Coordinates } from "@/shared/coordinates";
import { cn } from "@/lib/utils";

const LeafletMap = lazy(() =>
  import("@/components/map/leaflet-map").then((module) => ({ default: module.LeafletMap })),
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
        <LeafletMap
          point={{ latitude, longitude }}
          accentColor={accentColor}
          ariaLabel={`Map showing ${label}`}
        />
      </Suspense>
    </div>
  );
}

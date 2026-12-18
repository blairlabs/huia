import type { Coordinates } from "@/shared/coordinates";
import { Map, MapControls, MapMarker } from "@/components/ui/map";

type VenueMapProps = {
  point: Coordinates;
  accentColor?: string;
  ariaLabel: string;
};

/** Interactive map section centred on `point` with a marker (tinted by `accentColor` when provided) and zoom controls. */
export function VenueMap({ point, accentColor, ariaLabel }: VenueMapProps) {
  return (
    <section
      className="isolate h-72 w-full overflow-hidden rounded-xl border"
      aria-label={ariaLabel}
    >
      <Map longitude={point.longitude} latitude={point.latitude}>
        <MapMarker longitude={point.longitude} latitude={point.latitude}>
          <div
            className="size-4 rounded-full border-2 border-background bg-primary"
            style={accentColor ? { backgroundColor: accentColor } : undefined}
          />
        </MapMarker>
        <MapControls />
      </Map>
    </section>
  );
}

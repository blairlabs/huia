import type { Coordinates } from "@/shared/coordinates";
import { Map, MapControls, MapMarker } from "@/components/ui/map";

type VenueMapProps = {
  point: Coordinates;
  accentColor?: string;
  ariaLabel: string;
};

export function VenueMap({ point, accentColor = "#2563eb", ariaLabel }: VenueMapProps) {
  return (
    <section
      className="isolate h-72 w-full overflow-hidden rounded-xl border"
      aria-label={ariaLabel}
    >
      <Map longitude={point.longitude} latitude={point.latitude}>
        <MapMarker longitude={point.longitude} latitude={point.latitude}>
          <div
            className="size-4 rounded-full border-2 border-gray-800 opacity-85"
            style={{ backgroundColor: accentColor }}
          />
        </MapMarker>
        <MapControls />
      </Map>
    </section>
  );
}

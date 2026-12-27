import type { Coordinates } from "@/shared/coordinates";
import { Map, MapControls, MapMarker } from "@/components/ui/map";

type VenueMapProps = {
  point: Coordinates;
  accentColor?: string;
};

/** Renders an interactive map filling its container, centred on `point` with a marker (tinted by `accentColor` when provided) and zoom controls. */
export function VenueMap({ point, accentColor }: VenueMapProps) {
  return (
    <Map longitude={point.longitude} latitude={point.latitude}>
      <MapMarker longitude={point.longitude} latitude={point.latitude}>
        <div
          className="size-4 rounded-full border-2 border-background bg-primary"
          style={accentColor ? { backgroundColor: accentColor } : undefined}
        />
      </MapMarker>
      <MapControls />
    </Map>
  );
}

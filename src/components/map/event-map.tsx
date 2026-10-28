import { Suspense, lazy } from "react";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";

const LeafletMap = lazy(() =>
  import("@/components/map/leaflet-map").then((module) => ({ default: module.LeafletMap })),
);

type EventMapProps = {
  latitude: number;
  longitude: number;
  label: string;
  accentColor?: string;
  className?: string;
  /** When given, clicking the map moves the pin to the clicked point. */
  onPick?: (point: { latitude: number; longitude: number }) => void;
};

export function EventMap({
  latitude,
  longitude,
  label,
  accentColor,
  className,
  onPick,
}: EventMapProps) {
  const openStreetMapUrl = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;

  return (
    <Stack gap={2} className={className}>
      <Row gap={2} className="justify-between">
        <Text variant="muted">Location</Text>
        <a
          href={openStreetMapUrl}
          target="_blank"
          rel="noreferrer"
          className="text-sm underline-offset-4 hover:underline"
        >
          Open in OpenStreetMap
        </a>
      </Row>
      <Suspense fallback={<div className="h-72 w-full rounded-xl border bg-muted" />}>
        <LeafletMap
          point={{ latitude, longitude }}
          accentColor={accentColor}
          ariaLabel={`Map showing ${label}`}
          onPick={onPick}
        />
      </Suspense>
    </Stack>
  );
}

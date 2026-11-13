import { useEffect, useRef } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Coordinates } from "@/shared/coordinates";
import { cn } from "@/lib/utils";

const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const OSM_MAX_ZOOM = 19;
const DEFAULT_ACCENT_COLOR = "#2563eb";

const MARKER_STROKE_COLOR = "#1f2937";

export type MapPoint = Coordinates;

type LeafletMapProps = {
  point: MapPoint;
  zoom?: number;
  accentColor?: string;
  className?: string;
  ariaLabel: string;
};

export function LeafletMap({
  point,
  zoom = 15,
  accentColor = DEFAULT_ACCENT_COLOR,
  className,
  ariaLabel,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const markerRef = useRef<Leaflet.CircleMarker | null>(null);
  const viewRef = useRef({ point, zoom, accentColor });

  useEffect(() => {
    viewRef.current = { point, zoom, accentColor };
  }, [point, zoom, accentColor]);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    let cancelled = false;
    let map: Leaflet.Map | null = null;
    let resizeObserver: ResizeObserver | null = null;

    void (async () => {
      const L = await import("leaflet");

      if (cancelled) return;

      const initial = viewRef.current;

      map = L.map(container, {
        scrollWheelZoom: false,
        dragging: !L.Browser.mobile,
      }).setView([initial.point.latitude, initial.point.longitude], initial.zoom);

      L.tileLayer(OSM_TILE_URL, {
        attribution: OSM_ATTRIBUTION,
        maxZoom: OSM_MAX_ZOOM,
      }).addTo(map);

      markerRef.current = L.circleMarker([initial.point.latitude, initial.point.longitude], {
        color: MARKER_STROKE_COLOR,
        fillColor: initial.accentColor,
        radius: 8,
        weight: 2,
        fillOpacity: 0.85,
      }).addTo(map);

      resizeObserver = new ResizeObserver(() => map?.invalidateSize());
      resizeObserver.observe(container);

      mapRef.current = map;
    })();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      map?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;

    if (!map || !marker) return;

    const latlng: Leaflet.LatLngTuple = [point.latitude, point.longitude];

    marker.setLatLng(latlng);
    marker.setStyle({ fillColor: accentColor });
    map.setView(latlng, zoom);
  }, [point.latitude, point.longitude, zoom, accentColor]);

  return (
    <section
      ref={containerRef}
      className={cn("isolate h-72 w-full rounded-xl border", className)}
      aria-label={ariaLabel}
    />
  );
}

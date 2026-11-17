// mapcn https://github.com/AnmolSaini16/mapcn
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Map as MapLibreMap, Marker, type StyleSpecification, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

const MapContext = createContext<MapLibreMap | null>(null);

const streetStyle: StyleSpecification = {
  version: 8,
  sources: {
    openstreetmap: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  },
  layers: [{ id: "streets", type: "raster", source: "openstreetmap" }],
};

type MapProps = {
  children: ReactNode;
  longitude: number;
  latitude: number;
  zoom?: number;
  className?: string;
};

export function Map({ children, longitude, latitude, zoom = 14, className }: MapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const initialView = useRef({ longitude, latitude, zoom });

  useEffect(() => {
    if (!containerRef.current) return;
    setWorkerUrl(workerUrl);
    const initial = initialView.current;

    const instance = new MapLibreMap({
      container: containerRef.current,
      style: streetStyle,
      center: [initial.longitude, initial.latitude],
      zoom: initial.zoom,
      maxZoom: 18,
      scrollZoom: false,
      dragRotate: false,
      touchPitch: false,
      dragPan: !window.matchMedia("(pointer: coarse)").matches,
      attributionControl: { compact: false },
    });

    instance.touchZoomRotate.disableRotation();
    instance.keyboard.disableRotation();

    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(containerRef.current);
    instance.on("load", () => setMap(instance));

    return () => {
      observer.disconnect();
      instance.remove();
    };
  }, []);

  useEffect(() => {
    map?.jumpTo({ center: [longitude, latitude], zoom });
  }, [map, longitude, latitude, zoom]);

  return (
    <MapContext value={map}>
      <div ref={containerRef} className={cn("relative h-full w-full", className)}>
        {map && children}
      </div>
    </MapContext>
  );
}

export function MapMarker({
  longitude,
  latitude,
  children,
}: {
  longitude: number;
  latitude: number;
  children: ReactNode;
}) {
  const map = useContext(MapContext);
  const element = useMemo(() => document.createElement("div"), []);
  useEffect(() => {
    if (!map) return;

    const marker = new Marker({ element }).setLngLat([longitude, latitude]).addTo(map);

    return () => {
      marker.remove();
    };
  }, [map, element, longitude, latitude]);

  return createPortal(children, element);
}

export function MapControls() {
  const map = useContext(MapContext);

  return (
    <div className="absolute top-2 left-2 z-10 flex flex-col overflow-hidden rounded-md border bg-background shadow-sm">
      <button
        type="button"
        aria-label="Zoom in"
        className="flex size-8 items-center justify-center border-b hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => map?.zoomIn({ duration: 0 })}
      >
        <Plus className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Zoom out"
        className="flex size-8 items-center justify-center hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => map?.zoomOut({ duration: 0 })}
      >
        <Minus className="size-4" />
      </button>
    </div>
  );
}

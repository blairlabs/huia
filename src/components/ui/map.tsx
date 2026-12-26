/*
MIT License

Copyright (c) 2025 Anmoldeep Singh

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// mapcn https://github.com/AnmolSaini16/mapcn
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Result } from "effect";
import { Minus, Plus } from "lucide-react";
import { useTheme } from "@/components/theme-context";
import { Button } from "@/components/ui/button";
import { initializeMap, listenForMapErrors } from "@/components/ui/map-boundary";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { cn } from "@/lib/utils";

const MapContext = createContext<MapLibreMap | null>(null);

const mapStyles = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

type MapProps = {
  children: ReactNode;
  longitude: number;
  latitude: number;
  zoom?: number;
  className?: string;
};

/** Interactive MapLibre map synchronised to the active theme, defaulting zoom to 14 with rotation and scroll zoom disabled, showing "Map unavailable" while WebGL or the map style has failed. */
export function Map({ children, longitude, latitude, zoom = 14, className }: MapProps) {
  const { resolvedTheme } = useTheme();
  const appliedStyle = useRef(mapStyles[resolvedTheme]);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const initialView = useRef({ longitude, latitude, zoom });

  const containerRef = useCallback((container: HTMLDivElement | null) => {
    if (!container) return;

    setWorkerUrl(workerUrl);
    const initial = initialView.current;

    const created = initializeMap(
      () =>
        new MapLibreMap({
          container,
          style: appliedStyle.current,
          center: [initial.longitude, initial.latitude],
          zoom: initial.zoom,
          maxZoom: 18,
          scrollZoom: false,
          dragRotate: false,
          touchPitch: false,
          dragPan: !window.matchMedia("(pointer: coarse)").matches,
          attributionControl: { compact: false },
        }),
    );

    if (Result.isFailure(created)) {
      reportUnexpectedError(created.failure);
      setUnavailable(true);

      return;
    }

    const instance = created.success;
    listenForMapErrors(instance, {
      onUnavailable: () => setUnavailable(true),
      onAvailable: () => setUnavailable(false),
      report: reportUnexpectedError,
    });
    instance.touchZoomRotate.disableRotation();
    instance.keyboard.disableRotation();
    setMap(instance);

    return () => {
      instance.remove();
    };
  }, []);

  useEffect(() => {
    const style = mapStyles[resolvedTheme];

    if (appliedStyle.current === style) return;

    map?.setStyle(style);
    appliedStyle.current = style;
  }, [map, resolvedTheme]);

  useEffect(() => {
    map?.jumpTo({ center: [longitude, latitude], zoom });
  }, [map, longitude, latitude, zoom]);

  return (
    <MapContext value={map}>
      <div className={cn("relative h-full w-full", className)}>
        <div ref={containerRef} inert={unavailable} className="relative h-full w-full">
          {!unavailable && map && children}
        </div>
        {unavailable ? (
          <p className="absolute inset-0 z-10 grid place-items-center bg-muted text-sm text-muted-foreground">
            Map unavailable
          </p>
        ) : null}
      </div>
    </MapContext>
  );
}

/** Renders children inside a MapLibre marker positioned at the given longitude and latitude within an enclosing `Map`. */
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
  // oxlint-disable-next-line react-doctor/no-unguarded-browser-global-in-render-or-hook-init -- Map renders its children only once the client-side MapLibre instance exists, so this never runs on the server.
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

/** Top-left zoom-in and zoom-out button overlay controlling the enclosing `Map`. */
export function MapControls() {
  const map = useContext(MapContext);

  return (
    <div className="absolute top-2 left-2 z-10 flex flex-col overflow-hidden rounded-md border bg-background shadow-sm">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Zoom in"
        className="rounded-none focus-visible:ring-inset border-b-border pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        onClick={() => map?.zoomIn({ duration: 0 })}
      >
        <Plus className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Zoom out"
        className="rounded-none focus-visible:ring-inset pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        onClick={() => map?.zoomOut({ duration: 0 })}
      >
        <Minus className="size-4" />
      </Button>
    </div>
  );
}

import {
  AJAXError,
  ErrorEvent,
  Evented,
  GPUInitializationError,
  MapStyleLoadEvent,
} from "maplibre-gl";
import type { MapEventType } from "maplibre-gl";
import { Result } from "effect";
import { expect, test, vi } from "vite-plus/test";
import { initializeMap, listenForMapErrors } from "@/components/ui/map-boundary";
import type { MapBoundaryError } from "@/components/ui/map-boundary";
import { shouldNeverHappen } from "@/shared/defects";

test("returns the created map", () => {
  const map = { name: "map" };

  expect(Result.getOrThrow(initializeMap(() => map))).toBe(map);
});

test("reports MapLibre's GPUInitializationError as WebGlUnavailable", () => {
  const cause = new GPUInitializationError({}, null);

  const failure = Result.match(
    initializeMap(() => {
      throw cause;
    }),
    {
      onSuccess: () => shouldNeverHappen("Expected a failure result"),
      onFailure: (error) => error,
    },
  );

  expect(failure._tag).toBe("MapBoundaryError");
  expect(failure).toMatchObject({
    operation: "initializeMap",
    reason: "WebGlUnavailable",
    cause,
  });
});

test("lets an unrelated error that mentions WebGL propagate as a defect", () => {
  expect(() =>
    initializeMap(() => {
      throw new Error("Failed to compile WebGL shader");
    }),
  ).toThrow("Failed to compile WebGL shader");
});

class FakeMap extends Evented<MapEventType> {}

const styleUrl = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

function watch(map: FakeMap) {
  const reports: MapBoundaryError[] = [];
  const unavailable = { count: 0, showing: false };

  listenForMapErrors(map, {
    onUnavailable: () => {
      unavailable.count += 1;
      unavailable.showing = true;
    },
    onAvailable: () => {
      unavailable.showing = false;
    },
    report: (error) => reports.push(error),
  });

  return { reports, unavailable };
}

test("marks the map unavailable and reports once when the style fails to load", () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const map = new FakeMap();
  const { reports, unavailable } = watch(map);
  const cause = new AJAXError(503, "Service Unavailable", styleUrl, new Blob());

  map.fire(new ErrorEvent(cause, { style: {} }));

  expect(unavailable.count).toBe(1);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    operation: "loadMap",
    reason: "StyleUnavailable",
    cause,
  });
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();
});

test("shows the map again when a later style loads after the first failed", () => {
  const map = new FakeMap();
  const { reports, unavailable } = watch(map);

  map.fire(new ErrorEvent(new AJAXError(503, "Service Unavailable", styleUrl, new Blob())));
  expect(unavailable.showing).toBe(true);

  map.fire(new MapStyleLoadEvent());

  expect(unavailable.showing).toBe(false);
  expect(reports).toHaveLength(1);
});

test("ignores tile errors bubbled up with a sourceId", () => {
  const map = new FakeMap();
  const { reports, unavailable } = watch(map);
  const tile = { tile: {}, sourceId: "protomaps" };

  map.fire(new ErrorEvent(new AJAXError(0, "Failed to fetch", "tile.mvt", new Blob()), tile));
  map.fire(new MapStyleLoadEvent());
  map.fire(new ErrorEvent(new AJAXError(500, "Server Error", "tile.mvt", new Blob()), tile));

  expect(unavailable.count).toBe(0);
  expect(reports).toEqual([]);
});

test("reports one MapFailed for repeated errors after the style loads, keeping the map", () => {
  const map = new FakeMap();
  const { reports, unavailable } = watch(map);

  map.fire(new MapStyleLoadEvent());
  map.fire(new ErrorEvent(new AJAXError(404, "Not Found", "sprite.json", new Blob())));
  map.fire(new ErrorEvent(new AJAXError(0, "Failed to fetch", styleUrl, new Blob())));

  expect(unavailable.count).toBe(0);
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({ operation: "loadMap", reason: "MapFailed" });
});

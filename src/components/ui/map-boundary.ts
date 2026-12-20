import { Data, Result } from "effect";
import { GPUInitializationError } from "maplibre-gl";
import type { Evented, MapEventType } from "maplibre-gl";

/** Expected failure when the browser cannot create the GPU context a map needs, or MapLibre reports an error while loading the map. */
export class MapBoundaryError extends Data.TaggedError("MapBoundaryError")<{
  readonly operation: "initializeMap" | "loadMap";
  readonly reason: "WebGlUnavailable" | "StyleUnavailable" | "MapFailed";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Creates a map with `create`, translating MapLibre's `GPUInitializationError` and leaving every
 * other error to propagate as a defect.
 *
 * @returns The created map, or fails with `MapBoundaryError` (`WebGlUnavailable`).
 */
export function initializeMap<TMap>(create: () => TMap): Result.Result<TMap, MapBoundaryError> {
  try {
    return Result.succeed(create());
  } catch (cause) {
    if (!(cause instanceof GPUInitializationError)) throw cause;

    return Result.fail(
      new MapBoundaryError({
        operation: "initializeMap",
        reason: "WebGlUnavailable",
        message:
          "The browser could not start WebGL, so the map is not shown. Check the browser and device in this report to see whether WebGL is turned off.",
        cause,
      }),
    );
  }
}

/** Callbacks `listenForMapErrors` calls for a map's asynchronous failures. */
type MapErrorHandlers = {
  /** Called for each failure that leaves the map blank, so it may run more than once. */
  readonly onUnavailable: () => void;
  /** Called on each `style.load`, including a later style that loads after a failed one. */
  readonly onAvailable: () => void;
  /** Called with the first failure only. */
  readonly report: (error: MapBoundaryError) => void;
};

/**
 * Handles MapLibre's `error` event, which carries the style, sprite, tile and worker failures that
 * MapLibre otherwise only logs with `console.error`. Tile and source errors carry a `sourceId` and
 * are ignored as network noise MapLibre recovers from. Any other error before `style.load` leaves
 * the map blank, so it calls `onUnavailable`; each `style.load` calls `onAvailable`. Reports at most
 * one `MapBoundaryError` per map.
 */
export function listenForMapErrors(
  map: Evented<MapEventType>,
  { onUnavailable, onAvailable, report }: MapErrorHandlers,
): void {
  let styleLoaded = false;
  let reported = false;

  map.on("style.load", () => {
    styleLoaded = true;
    onAvailable();
  });
  map.on("error", (event) => {
    if ("sourceId" in event) return;

    if (!styleLoaded) onUnavailable();

    if (reported) return;

    reported = true;
    report(
      styleLoaded
        ? new MapBoundaryError({
            operation: "loadMap",
            reason: "MapFailed",
            message:
              "MapLibre reported an error after the map style loaded. Inspect the cause for the failing resource.",
            cause: event.error,
          })
        : new MapBoundaryError({
            operation: "loadMap",
            reason: "StyleUnavailable",
            message:
              "MapLibre could not load the map style, so the map is not shown. Check that the style URL in the cause still loads.",
            cause: event.error,
          }),
    );
  });
}

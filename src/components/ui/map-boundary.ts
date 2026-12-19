import { Data, Result } from "effect";
import { GPUInitializationError } from "maplibre-gl";

/** Expected failure when the browser cannot create the GPU context a map needs. */
export class MapBoundaryError extends Data.TaggedError("MapBoundaryError")<{
  readonly operation: "initializeMap";
  readonly reason: "WebGlUnavailable";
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
        message: "The browser could not start WebGL, so the map is not shown.",
        cause,
      }),
    );
  }
}

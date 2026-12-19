import { Context, Data, Effect, Layer } from "effect";
import { buildPlaceSearchUrl, parsePlaceResults } from "@/convex/lib/geo";
import type { PhotonResponseError, PlaceCandidate } from "@/convex/lib/geo";
import { OUTBOUND_USER_AGENT } from "@/convex/lib/outboundUserAgent";

const REQUEST_TIMEOUT_MS = 8_000;

/** Failure returned when Photon cannot be reached, times out, answers with a non-2xx status, or its body cannot be read. */
export class PhotonRequestError extends Data.TaggedError("PhotonRequestError")<{
  readonly operation: "searchPlaces";
  readonly reason: "Timeout" | "Network" | "HttpStatus" | "ReadBody";
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

function photonRequestFailed(
  signal: AbortSignal,
  cause: unknown,
  unreachable: "Network" | "ReadBody",
) {
  const reason = signal.aborted ? "Timeout" : unreachable;

  return new PhotonRequestError({
    operation: "searchPlaces",
    reason,
    message: `Photon Location search failed (${reason}). Retry the search shortly.`,
    cause,
  });
}

const fetchPhoton = Effect.fn("PlaceSearch.fetchPhoton")(function* (url: string) {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

  const response = yield* Effect.tryPromise({
    try: async () =>
      await fetch(url, {
        headers: { "User-Agent": OUTBOUND_USER_AGENT, Accept: "application/json" },
        signal,
      }),
    catch: (cause) => photonRequestFailed(signal, cause, "Network"),
  });

  if (!response.ok) {
    return yield* new PhotonRequestError({
      operation: "searchPlaces",
      reason: "HttpStatus",
      status: response.status,
      message: `Photon Location search returned HTTP ${response.status}. Retry the search shortly.`,
    });
  }

  return yield* Effect.tryPromise({
    try: async () => await response.text(),
    catch: (cause) => photonRequestFailed(signal, cause, "ReadBody"),
  });
});

/** Location search against the Photon geocoder. */
export interface IPlaceSearch {
  /**
   * Searches Photon for Locations matching a normalised query.
   *
   * @returns Up to `PLACE_CANDIDATE_LIMIT` candidates, `PhotonRequestError` when Photon cannot be reached, times out, answers with a non-2xx status, or its body cannot be read, or `PhotonResponseError` when the body is not a GeoJSON feature collection.
   */
  readonly search: (
    query: string,
  ) => Effect.Effect<PlaceCandidate[], PhotonRequestError | PhotonResponseError>;
}

/** Effect service wrapping the Photon geocoder for Convex actions. */
export class PlaceSearch extends Context.Service<PlaceSearch, IPlaceSearch>()("huia/PlaceSearch") {}

/** Builds the `PlaceSearch` service that calls Photon over `fetch` with an 8-second timeout. */
export const makePlaceSearch = Effect.succeed(
  PlaceSearch.of({
    search: Effect.fn("PlaceSearch.search")(function* (query: string) {
      const body = yield* fetchPhoton(buildPlaceSearchUrl(query));

      return yield* Effect.fromResult(parsePlaceResults(body));
    }),
  }),
);

/** `PlaceSearch` Layer built by `makePlaceSearch`; it has no Effect service dependencies. */
export const placeSearchLayerWithoutDependencies = Layer.effect(PlaceSearch, makePlaceSearch);

/** Production `PlaceSearch` Layer. */
export const placeSearchLayer = placeSearchLayerWithoutDependencies;

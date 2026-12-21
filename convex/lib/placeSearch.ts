import { Context, Data, Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { buildPlaceSearchUrl, parsePlaceResults } from "@/convex/lib/geo";
import type { PhotonResponseError, PlaceCandidate } from "@/convex/lib/geo";
import {
  outboundHttpClientLayer,
  outboundHttpFailure,
  readCappedText,
} from "@/convex/lib/outboundHttp";
import type { OutboundHttpError, OutboundHttpFailure } from "@/convex/lib/outboundHttp";

const REQUEST_TIMEOUT = "8 seconds";

/** Largest Photon body read; a full page of candidates is a few kilobytes. */
const MAX_BODY_BYTES = 1024 * 1024;

/** Failure returned when Photon cannot be reached, times out, answers with a non-2xx status, or its body cannot be read or is too large. */
export class PhotonRequestError extends Data.TaggedError("PhotonRequestError")<{
  readonly operation: "searchPlaces";
  readonly reason: "Timeout" | "Network" | "HttpStatus" | "ReadBody" | "TooLarge";
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

function photonRequestFailed(failure: OutboundHttpFailure): PhotonRequestError {
  if (failure.reason === "HttpStatus") {
    return new PhotonRequestError({
      operation: "searchPlaces",
      reason: "HttpStatus",
      status: failure.status,
      message: `Photon Location search returned HTTP ${failure.status}.`,
    });
  }

  return new PhotonRequestError({
    operation: "searchPlaces",
    reason: failure.reason,
    message: `Photon Location search failed (${failure.reason}).`,
    ...("cause" in failure ? { cause: failure.cause } : null),
  });
}

function failPhotonRequest(error: OutboundHttpError): Effect.Effect<never, PhotonRequestError> {
  return outboundHttpFailure(error).pipe(
    Effect.flatMap((failure) => Effect.fail(photonRequestFailed(failure))),
  );
}

/** Locations the test `PlaceSearch` knows, in Photon's ranking order. */
const testPlaces: readonly PlaceCandidate[] = [
  {
    label: "Engineering 405, Auckland",
    latitude: -36.8525,
    longitude: 174.7693,
    countryCode: "NZ",
  },
  { label: "Te Papa, Wellington", latitude: -41.2905, longitude: 174.782, countryCode: "NZ" },
  {
    label: "Auckland Domain, Auckland",
    latitude: -36.8606,
    longitude: 174.7772,
    countryCode: "NZ",
  },
  {
    label: "Sydney Opera House, Sydney",
    latitude: -33.8568,
    longitude: 151.2153,
    countryCode: "AU",
  },
];

/** Location search against the Photon geocoder. */
export interface IPlaceSearch {
  /**
   * Searches Photon for Locations matching a normalised query.
   *
   * @returns Up to `PLACE_CANDIDATE_LIMIT` candidates, `PhotonRequestError` when Photon cannot be reached, times out, answers with a non-2xx status, or its body cannot be read or is too large, or `PhotonResponseError` when the body is not a GeoJSON feature collection.
   */
  readonly search: (
    query: string,
  ) => Effect.Effect<PlaceCandidate[], PhotonRequestError | PhotonResponseError>;
}

/** Effect service wrapping the Photon geocoder for Convex actions. */
export class PlaceSearch extends Context.Service<PlaceSearch, IPlaceSearch>()("huia/PlaceSearch") {}

/**
 * Builds the `PlaceSearch` service that calls Photon over `HttpClient` with an 8-second timeout
 * covering the body read. Each request is scoped, so its response is released on every exit,
 * including a rejected status whose body is never read.
 */
export const makePlaceSearch = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.withScope);

  return PlaceSearch.of({
    search: Effect.fn("PlaceSearch.search")(function* (query: string) {
      const body = yield* client
        .execute(
          HttpClientRequest.get(buildPlaceSearchUrl(query)).pipe(HttpClientRequest.acceptJson),
        )
        .pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap((response) => readCappedText(response, MAX_BODY_BYTES)),
          Effect.scoped,
          Effect.timeout(REQUEST_TIMEOUT),
          Effect.catchTags({
            HttpClientError: failPhotonRequest,
            ResponseBodyTooLargeError: failPhotonRequest,
            TimeoutError: failPhotonRequest,
          }),
        );

      return yield* Effect.fromResult(parsePlaceResults(body));
    }),
  });
});

/** `PlaceSearch` Layer built by `makePlaceSearch`; it needs an `HttpClient`. */
export const placeSearchLayerWithoutDependencies = Layer.effect(PlaceSearch, makePlaceSearch);

/** Production `PlaceSearch` Layer on the outbound `HttpClient`. */
export const placeSearchLayer = placeSearchLayerWithoutDependencies.pipe(
  Layer.provide(outboundHttpClientLayer),
);

/** `PlaceSearch` Layer that matches the query against a fixed list of Locations, case-insensitively, with no network. */
export const placeSearchTestLayer = Layer.succeed(PlaceSearch, {
  search: (query) => {
    const needle = query.toLowerCase();

    return Effect.succeed(testPlaces.filter((place) => place.label.toLowerCase().includes(needle)));
  },
});

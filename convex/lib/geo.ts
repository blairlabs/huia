import * as Data from "effect/Data";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { Coordinates } from "@/shared/coordinates";
import {
  PLACE_CANDIDATE_LIMIT,
  PLACE_LABEL_MAX_CHARS,
  PLACE_QUERY_MAX_CHARS,
  PLACE_QUERY_MIN_CHARS,
  PLACE_RESULT_LIMIT,
} from "@/shared/limits";
import { cutText } from "@/shared/cut-text";
import { parseJson } from "@/shared/json";

const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";

/** Location coordinates paired with a formatted display label. */
export type PlaceResult = Coordinates & {
  label: string;
};

/** Geocoder Location candidate including an uppercase ISO country code for ranking. */
export type PlaceCandidate = PlaceResult & {
  countryCode: string | null;
};

/** Failure returned when a Location search query is outside the provider's length limits after trimming. */
export class PlaceQueryError extends Data.TaggedError("PlaceQueryError")<{
  readonly operation: "normalisePlaceQuery";
  readonly reason: "TooShort" | "TooLong";
  readonly length: number;
  readonly message: string;
}> {}

/**
 * Trims and collapses whitespace in a Location search query.
 *
 * @returns The normalised query, or `PlaceQueryError` when it is shorter than `PLACE_QUERY_MIN_CHARS` or longer than `PLACE_QUERY_MAX_CHARS`.
 */
export function normalisePlaceQuery(value: string): Result.Result<string, PlaceQueryError> {
  const query = value.trim().replaceAll(/\s+/gu, " ");

  if (query.length < PLACE_QUERY_MIN_CHARS) {
    return Result.fail(
      new PlaceQueryError({
        operation: "normalisePlaceQuery",
        reason: "TooShort",
        length: query.length,
        message: `The Location search has fewer than ${PLACE_QUERY_MIN_CHARS} characters.`,
      }),
    );
  }

  if (query.length > PLACE_QUERY_MAX_CHARS) {
    return Result.fail(
      new PlaceQueryError({
        operation: "normalisePlaceQuery",
        reason: "TooLong",
        length: query.length,
        message: `The Location search has more than ${PLACE_QUERY_MAX_CHARS} characters.`,
      }),
    );
  }

  return Result.succeed(query);
}

/** Checks that latitude (`-90..90`) and longitude (`-180..180`) are finite numbers within geographic bounds. */
export function isValidCoordinates(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/** Builds the Photon geocoder API URL for a normalised Location query with English results capped at `PLACE_CANDIDATE_LIMIT`. */
export function buildPlaceSearchUrl(query: string): string {
  const params = new URLSearchParams({
    q: query,
    limit: String(PLACE_CANDIDATE_LIMIT),
    lang: "en",
  });

  return `${PHOTON_SEARCH_URL}?${params.toString()}`;
}

const optionalText = Schema.optional(Schema.NullOr(Schema.String));

const PhotonPlace = Schema.Struct({
  geometry: Schema.Struct({
    coordinates: Schema.Tuple([Schema.Finite, Schema.Finite]),
  }),
  properties: Schema.Struct({
    name: optionalText,
    housenumber: optionalText,
    street: optionalText,
    locality: optionalText,
    district: optionalText,
    city: optionalText,
    county: optionalText,
    state: optionalText,
    country: optionalText,
    postcode: optionalText,
    countrycode: optionalText,
  }),
});

const PhotonFeatureCollection = Schema.Struct({
  features: Schema.Array(Schema.Json),
});

const decodePhotonPlace = Schema.decodeUnknownOption(PhotonPlace);

const decodePhotonFeatureCollection = Schema.decodeUnknownResult(PhotonFeatureCollection);

type PhotonProperties = (typeof PhotonPlace.Type)["properties"];

type PhotonFeature = (typeof PhotonFeatureCollection.Type)["features"][number];

function collapseConsecutive(parts: string[]): string[] {
  const collapsed: string[] = [];

  for (const part of parts) {
    const trimmed = part.trim();

    if (trimmed !== "" && collapsed.at(-1) !== trimmed) collapsed.push(trimmed);
  }

  return collapsed;
}

function placeLabel(properties: PhotonProperties): string {
  const name = properties.name?.trim();

  const address = [properties.housenumber?.trim(), properties.street?.trim()]
    .filter((part): part is string => Boolean(part))
    .join(" ");

  const parts: string[] = [];

  if (name) {
    parts.push(name);

    if (address) parts.push(address);
  } else if (address) {
    parts.push(address);
  }

  const area = properties.locality ?? properties.district;

  if (area) parts.push(area);

  if (properties.city) parts.push(properties.city);

  if (properties.country) parts.push(properties.country);

  return collapseConsecutive(parts).join(", ");
}

function toPlaceResult(feature: PhotonFeature) {
  const place = decodePhotonPlace(feature);

  if (Option.isNone(place)) return null;

  const { geometry, properties } = place.value;
  const [longitude, latitude] = geometry.coordinates;

  if (!isValidCoordinates(latitude, longitude)) return null;

  const label = cutText(placeLabel(properties), PLACE_LABEL_MAX_CHARS).trim();

  if (label === "") return null;

  const countryCode = properties.countrycode?.trim().toUpperCase() || null;

  return { latitude, longitude, label, countryCode };
}

function placeKey(place: PlaceCandidate): string {
  const roundedLatitude = place.latitude.toFixed(4);
  const roundedLongitude = place.longitude.toFixed(4);

  return `${place.label}|${roundedLatitude}|${roundedLongitude}`;
}

/** Failure returned when a Photon response body is not a JSON GeoJSON feature collection. */
export class PhotonResponseError extends Data.TaggedError("PhotonResponseError")<{
  readonly operation: "parsePlaceResults";
  readonly reason: "InvalidJson" | "InvalidShape";
  readonly message: string;
  readonly cause: unknown;
}> {}

function photonFeatures(
  body: string,
): Result.Result<readonly PhotonFeature[], PhotonResponseError> {
  const json = Result.mapError(
    parseJson(body),
    (cause) =>
      new PhotonResponseError({
        operation: "parsePlaceResults",
        reason: "InvalidJson",
        message: "Photon returned a body that is not JSON.",
        cause,
      }),
  );

  return Result.flatMap(json, (payload) =>
    decodePhotonFeatureCollection(payload).pipe(
      Result.map(({ features }) => features),
      Result.mapError(
        (cause) =>
          new PhotonResponseError({
            operation: "parsePlaceResults",
            reason: "InvalidShape",
            message: "Photon returned JSON that is not a feature collection.",
            cause,
          }),
      ),
    ),
  );
}

/**
 * Parses a Photon GeoJSON response string into deduplicated `PlaceCandidate` entries, skipping features that are malformed, off the map, or unlabelled.
 *
 * @returns The candidates, or `PhotonResponseError` when the body is not JSON or not a feature collection.
 */
export function parsePlaceResults(
  body: string,
): Result.Result<PlaceCandidate[], PhotonResponseError> {
  const features = photonFeatures(body);

  if (Result.isFailure(features)) return Result.fail(features.failure);

  const places: PlaceCandidate[] = [];
  const seen = new Set<string>();

  for (const feature of features.success) {
    const place = toPlaceResult(feature);

    if (!place) continue;

    const key = placeKey(place);

    if (seen.has(key)) continue;

    seen.add(key);
    places.push(place);

    if (places.length === PLACE_CANDIDATE_LIMIT) break;
  }

  return Result.succeed(places);
}

/** Orders `PlaceCandidate` matches with the Organisation's country first and truncates the list to `PLACE_RESULT_LIMIT`. */
export function rankPlacesByCountry(places: PlaceCandidate[], country: string): PlaceResult[] {
  const inCountry = places.filter((place) => place.countryCode === country);
  const elsewhere = places.filter((place) => place.countryCode !== country);

  return [...inCountry, ...elsewhere]
    .slice(0, PLACE_RESULT_LIMIT)
    .map(({ latitude, longitude, label }) => ({ latitude, longitude, label }));
}

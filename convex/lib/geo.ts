import { Data, Result } from "effect";
import { z } from "zod";
import type { Coordinates } from "@/shared/coordinates";
import {
  PLACE_CANDIDATE_LIMIT,
  PLACE_LABEL_MAX_CHARS,
  PLACE_QUERY_MAX_CHARS,
  PLACE_QUERY_MIN_CHARS,
  PLACE_RESULT_LIMIT,
} from "@/shared/limits";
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
        message: `The Location search has fewer than ${PLACE_QUERY_MIN_CHARS} characters. Type more of the place name.`,
      }),
    );
  }

  if (query.length > PLACE_QUERY_MAX_CHARS) {
    return Result.fail(
      new PlaceQueryError({
        operation: "normalisePlaceQuery",
        reason: "TooLong",
        length: query.length,
        message: `The Location search has more than ${PLACE_QUERY_MAX_CHARS} characters. Shorten it and search again.`,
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

const optionalText = z.string().nullish();

const photonPlace = z.object({
  geometry: z.object({
    coordinates: z.tuple([z.number(), z.number()]),
  }),
  properties: z.object({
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

const photonFeatureCollection = z.object({
  features: z.array(z.json()),
});

type PhotonProperties = z.infer<typeof photonPlace>["properties"];

type PhotonFeature = z.infer<typeof photonFeatureCollection>["features"][number];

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
  const parsed = photonPlace.safeParse(feature);

  if (!parsed.success) return null;

  const [longitude, latitude] = parsed.data.geometry.coordinates;

  if (!isValidCoordinates(latitude, longitude)) return null;

  const label = placeLabel(parsed.data.properties).slice(0, PLACE_LABEL_MAX_CHARS).trim();

  if (label === "") return null;

  const countryCode = parsed.data.properties.countrycode?.trim().toUpperCase() || null;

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

function photonFeatures(body: string): Result.Result<PhotonFeature[], PhotonResponseError> {
  const json = Result.mapError(
    parseJson(body),
    (cause) =>
      new PhotonResponseError({
        operation: "parsePlaceResults",
        reason: "InvalidJson",
        message: "Photon returned a body that is not JSON. Retry the Location search shortly.",
        cause,
      }),
  );

  return Result.flatMap(json, (payload) => {
    const parsed = photonFeatureCollection.safeParse(payload);

    if (parsed.success) return Result.succeed(parsed.data.features);

    return Result.fail(
      new PhotonResponseError({
        operation: "parsePlaceResults",
        reason: "InvalidShape",
        message:
          "Photon returned JSON that is not a feature collection. Retry the Location search shortly.",
        cause: parsed.error,
      }),
    );
  });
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

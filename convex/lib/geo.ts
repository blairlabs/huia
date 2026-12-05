import { ConvexError } from "convex/values";
import { z } from "zod";
import type { Coordinates } from "@/shared/coordinates";
import {
  PLACE_CANDIDATE_LIMIT,
  PLACE_LABEL_MAX_CHARS,
  PLACE_QUERY_MAX_CHARS,
  PLACE_QUERY_MIN_CHARS,
  PLACE_RESULT_LIMIT,
} from "@/shared/limits";
import { PLACE_QUERY_TOO_SHORT_MESSAGE } from "@/shared/place-search";

const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";

export type PlaceResult = Coordinates & {
  label: string;
};

export type PlaceCandidate = PlaceResult & {
  countryCode: string | null;
};

export function normalisePlaceQuery(value: string): string {
  const query = value.trim().replaceAll(/\s+/gu, " ");

  if (query.length < PLACE_QUERY_MIN_CHARS) {
    throw new ConvexError(PLACE_QUERY_TOO_SHORT_MESSAGE);
  }

  if (query.length > PLACE_QUERY_MAX_CHARS) {
    throw new ConvexError(`Search is limited to ${PLACE_QUERY_MAX_CHARS} characters`);
  }

  return query;
}

export function assertCoordinates(latitude: number, longitude: number): void {
  const inRange =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;

  if (!inRange) throw new ConvexError("Enter a valid latitude and longitude");
}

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

function toPlaceResult(feature: z.infer<typeof photonFeatureCollection>["features"][number]) {
  const parsed = photonPlace.safeParse(feature);

  if (!parsed.success) return null;

  const [longitude, latitude] = parsed.data.geometry.coordinates;

  try {
    assertCoordinates(latitude, longitude);
  } catch {
    return null;
  }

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

export function parsePlaceResults(body: string): PlaceCandidate[] {
  let payload: unknown;

  try {
    payload = JSON.parse(body);
  } catch {
    return [];
  }

  const parsed = photonFeatureCollection.safeParse(payload);

  if (!parsed.success) return [];

  const places: PlaceCandidate[] = [];
  const seen = new Set<string>();

  for (const feature of parsed.data.features) {
    const place = toPlaceResult(feature);

    if (!place) continue;

    const key = placeKey(place);

    if (seen.has(key)) continue;

    seen.add(key);
    places.push(place);

    if (places.length === PLACE_CANDIDATE_LIMIT) break;
  }

  return places;
}

export function rankPlacesByCountry(places: PlaceCandidate[], country: string): PlaceResult[] {
  const inCountry = places.filter((place) => place.countryCode === country);
  const elsewhere = places.filter((place) => place.countryCode !== country);

  return [...inCountry, ...elsewhere]
    .slice(0, PLACE_RESULT_LIMIT)
    .map(({ latitude, longitude, label }) => ({ latitude, longitude, label }));
}

import { ConvexError } from "convex/values";
import { z } from "zod";

// Place search limits, shared by the server action, the admin field and tests.
export const PLACE_QUERY_MIN_CHARS = 2;
export const PLACE_QUERY_MAX_CHARS = 200;
export const PLACE_RESULT_LIMIT = 6;
export const PLACE_LABEL_MAX_CHARS = 200;

const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";
const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";

export type Coordinates = {
  latitude: number;
  longitude: number;
};

export type PlaceResult = Coordinates & {
  label: string;
};

/** Trim and collapse whitespace, rejecting queries the provider should not receive. */
export function normalisePlaceQuery(value: string): string {
  const query = value.trim().replaceAll(/\s+/gu, " ");

  if (query.length < PLACE_QUERY_MIN_CHARS) {
    throw new ConvexError(`Enter at least ${PLACE_QUERY_MIN_CHARS} characters to search`);
  }

  if (query.length > PLACE_QUERY_MAX_CHARS) {
    throw new ConvexError(`Search is limited to ${PLACE_QUERY_MAX_CHARS} characters`);
  }

  return query;
}

/** Reject coordinates no map can place, including NaN and Infinity. */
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

export function buildPlaceSearchUrl(query: string, bias?: Coordinates): string {
  const params = new URLSearchParams({
    q: query,
    limit: String(PLACE_RESULT_LIMIT),
    lang: "en",
  });

  if (bias) {
    params.set("lat", String(bias.latitude));
    params.set("lon", String(bias.longitude));
  }

  return `${PHOTON_SEARCH_URL}?${params.toString()}`;
}

export function buildPlaceReverseUrl(point: Coordinates): string {
  const params = new URLSearchParams({
    lat: String(point.latitude),
    lon: String(point.longitude),
    limit: "1",
    lang: "en",
  });

  return `${PHOTON_REVERSE_URL}?${params.toString()}`;
}

const optionalText = z.string().nullish();

// Photon's FeatureCollection, narrowed to the fields the label uses. Unknown
// properties are stripped, and features that do not match are dropped.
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

/** "Engineering 405, 20 Symonds Street, Waitematā, New Zealand / Aotearoa". */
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

  // Photon returns [longitude, latitude].
  const [longitude, latitude] = parsed.data.geometry.coordinates;

  try {
    assertCoordinates(latitude, longitude);
  } catch {
    return null;
  }

  const label = placeLabel(parsed.data.properties).slice(0, PLACE_LABEL_MAX_CHARS).trim();

  if (label === "") return null;

  return { latitude, longitude, label };
}

function placeKey(place: PlaceResult): string {
  const roundedLatitude = place.latitude.toFixed(4);
  const roundedLongitude = place.longitude.toFixed(4);

  return `${place.label}|${roundedLatitude}|${roundedLongitude}`;
}

/**
 * Parse a Photon response at the network boundary. A provider change returns no
 * places rather than throwing, so a search never fails the page.
 */
export function parsePlaceResults(body: string): PlaceResult[] {
  let payload: unknown;

  try {
    payload = JSON.parse(body);
  } catch {
    return [];
  }

  const parsed = photonFeatureCollection.safeParse(payload);

  if (!parsed.success) return [];

  const places: PlaceResult[] = [];
  const seen = new Set<string>();

  for (const feature of parsed.data.features) {
    const place = toPlaceResult(feature);

    if (!place) continue;

    const key = placeKey(place);

    if (seen.has(key)) continue;

    seen.add(key);
    places.push(place);

    if (places.length === PLACE_RESULT_LIMIT) break;
  }

  return places;
}

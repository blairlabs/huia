import { describe, expect, it } from "vitest";
import { ConvexError } from "convex/values";
import {
  PLACE_LABEL_MAX_CHARS,
  PLACE_QUERY_MAX_CHARS,
  assertCoordinates,
  buildPlaceReverseUrl,
  buildPlaceSearchUrl,
  normalisePlaceQuery,
  parsePlaceResults,
} from "./geo";

function photonFeature(feature: {
  coordinates: [number, number];
  properties: Record<string, string>;
}) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: feature.coordinates },
    properties: feature.properties,
  };
}

function photonBody(features: ReturnType<typeof photonFeature>[]) {
  return JSON.stringify({ type: "FeatureCollection", features });
}

const engineering = photonFeature({
  coordinates: [174.7693, -36.8525],
  properties: {
    name: "Engineering 405",
    housenumber: "20",
    street: "Symonds Street",
    district: "Waitematā",
    city: "Auckland",
    country: "New Zealand / Aotearoa",
  },
});

const queenStreet = photonFeature({
  coordinates: [174.7647, -36.8485],
  properties: {
    housenumber: "1",
    street: "Queen Street",
    locality: "Auckland CBD",
    city: "Auckland",
    country: "New Zealand / Aotearoa",
  },
});

describe("parsePlaceResults", () => {
  it("maps Photon's [longitude, latitude] to latitude and longitude and builds labels", () => {
    expect(parsePlaceResults(photonBody([engineering, queenStreet]))).toEqual([
      {
        latitude: -36.8525,
        longitude: 174.7693,
        label: "Engineering 405, 20 Symonds Street, Waitematā, Auckland, New Zealand / Aotearoa",
      },
      {
        latitude: -36.8485,
        longitude: 174.7647,
        label: "1 Queen Street, Auckland CBD, Auckland, New Zealand / Aotearoa",
      },
    ]);
  });

  it("drops duplicate places and collapses a repeated area", () => {
    const repeated = photonFeature({
      coordinates: [174.7647, -36.8485],
      properties: {
        housenumber: "1",
        street: "Queen Street",
        locality: "Auckland",
        city: "Auckland",
        country: "New Zealand / Aotearoa",
      },
    });

    const places = parsePlaceResults(photonBody([queenStreet, queenStreet, repeated]));

    expect(places.map((place) => place.label)).toEqual([
      "1 Queen Street, Auckland CBD, Auckland, New Zealand / Aotearoa",
      "1 Queen Street, Auckland, New Zealand / Aotearoa",
    ]);
  });

  it("drops features whose coordinates are outside the map", () => {
    const invalid = photonFeature({
      coordinates: [200, 95],
      properties: { name: "Nowhere" },
    });

    expect(parsePlaceResults(photonBody([invalid, engineering]))).toEqual([
      {
        latitude: -36.8525,
        longitude: 174.7693,
        label: "Engineering 405, 20 Symonds Street, Waitematā, Auckland, New Zealand / Aotearoa",
      },
    ]);
  });

  it("caps result count and label length", () => {
    const longName = "a".repeat(PLACE_LABEL_MAX_CHARS + 50);

    const features = Array.from({ length: 10 }, (_, index) =>
      photonFeature({
        coordinates: [170 + index, -40],
        properties: { name: `${longName} ${index}` },
      }),
    );

    const places = parsePlaceResults(photonBody(features));

    expect(places.length).toBeLessThanOrEqual(6);
    expect(places.every((place) => place.label.length <= PLACE_LABEL_MAX_CHARS)).toBe(true);
  });

  it("returns no places for malformed payloads instead of throwing", () => {
    expect(parsePlaceResults("not json")).toEqual([]);
    expect(parsePlaceResults("{}")).toEqual([]);
    expect(parsePlaceResults(JSON.stringify({ features: "not an array" }))).toEqual([]);
  });
});

describe("URL building", () => {
  it("encodes the query and asks for English results", () => {
    const url = new URL(buildPlaceSearchUrl("Symonds Street"));

    expect(url.origin + url.pathname).toBe("https://photon.komoot.io/api/");
    expect(url.searchParams.get("q")).toBe("Symonds Street");
    expect(url.searchParams.get("limit")).toBe("6");
    expect(url.searchParams.get("lang")).toBe("en");
    expect(url.searchParams.has("lat")).toBe(false);
    expect(url.searchParams.has("lon")).toBe(false);
  });

  it("adds a bias only when coordinates are given", () => {
    const url = new URL(
      buildPlaceSearchUrl("Symonds Street", { latitude: -36.85, longitude: 174.76 }),
    );

    expect(url.searchParams.get("lat")).toBe("-36.85");
    expect(url.searchParams.get("lon")).toBe("174.76");
  });

  it("builds a reverse lookup for one place", () => {
    const url = new URL(buildPlaceReverseUrl({ latitude: -36.85, longitude: 174.76 }));

    expect(url.origin + url.pathname).toBe("https://photon.komoot.io/reverse");
    expect(url.searchParams.get("lat")).toBe("-36.85");
    expect(url.searchParams.get("lon")).toBe("174.76");
    expect(url.searchParams.get("limit")).toBe("1");
  });
});

describe("normalisePlaceQuery", () => {
  it("trims and collapses whitespace", () => {
    expect(normalisePlaceQuery("  Symonds   Street \n Auckland ")).toBe("Symonds Street Auckland");
  });

  it("rejects queries outside the provider's limits", () => {
    expect(() => normalisePlaceQuery(" a ")).toThrow(ConvexError);
    expect(() => normalisePlaceQuery("a".repeat(PLACE_QUERY_MAX_CHARS + 1))).toThrow(ConvexError);
  });
});

describe("assertCoordinates", () => {
  it("accepts coordinates on the map", () => {
    expect(() => assertCoordinates(-36.85, 174.76)).not.toThrow();
    expect(() => assertCoordinates(-90, -180)).not.toThrow();
    expect(() => assertCoordinates(90, 180)).not.toThrow();
  });

  it("rejects coordinates off the map or not finite", () => {
    for (const [latitude, longitude] of [
      [91, 0],
      [-91, 0],
      [0, 181],
      [0, -181],
      [Number.NaN, 0],
      [0, Number.POSITIVE_INFINITY],
    ]) {
      expect(() => assertCoordinates(latitude, longitude)).toThrow(ConvexError);
    }
  });
});

import { describe, expect, it } from "vite-plus/test";
import { ConvexError } from "convex/values";
import {
  PLACE_CANDIDATE_LIMIT,
  PLACE_LABEL_MAX_CHARS,
  PLACE_QUERY_MAX_CHARS,
  PLACE_RESULT_LIMIT,
} from "@/shared/limits";
import {
  assertCoordinates,
  buildPlaceSearchUrl,
  normalisePlaceQuery,
  parsePlaceResults,
  rankPlacesByCountry,
} from "@/convex/lib/geo";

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

function clockTower(city: string, countrycode: string, longitude: number) {
  return photonFeature({
    coordinates: [longitude, -36],
    properties: { name: "Clock Tower", city, countrycode },
  });
}

describe("parsePlaceResults", () => {
  it("maps Photon's [longitude, latitude] to latitude and longitude and builds labels", () => {
    expect(parsePlaceResults(photonBody([engineering, queenStreet]))).toEqual([
      {
        latitude: -36.8525,
        longitude: 174.7693,
        label: "Engineering 405, 20 Symonds Street, Waitematā, Auckland, New Zealand / Aotearoa",
        countryCode: null,
      },
      {
        latitude: -36.8485,
        longitude: 174.7647,
        label: "1 Queen Street, Auckland CBD, Auckland, New Zealand / Aotearoa",
        countryCode: null,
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
        countryCode: null,
      },
    ]);
  });

  it("caps candidate count and label length", () => {
    const longName = "a".repeat(PLACE_LABEL_MAX_CHARS + 50);

    const features = Array.from({ length: PLACE_CANDIDATE_LIMIT + 5 }, (_, index) =>
      photonFeature({
        coordinates: [170 + index, -40],
        properties: { name: `${longName} ${index}` },
      }),
    );

    const places = parsePlaceResults(photonBody(features));

    expect(places).toHaveLength(PLACE_CANDIDATE_LIMIT);
    expect(places.every((place) => place.label.length <= PLACE_LABEL_MAX_CHARS)).toBe(true);
  });

  it("reads Photon's countrycode in upper case", () => {
    const tower = photonFeature({
      coordinates: [174.7689, -36.8509],
      properties: { name: "Clock Tower", city: "Auckland", countrycode: "nz" },
    });

    expect(parsePlaceResults(photonBody([tower]))[0]?.countryCode).toBe("NZ");
  });

  it("returns no places for malformed payloads instead of throwing", () => {
    expect(parsePlaceResults("not json")).toEqual([]);
    expect(parsePlaceResults("{}")).toEqual([]);
    expect(parsePlaceResults(JSON.stringify({ features: "not an array" }))).toEqual([]);
  });
});

describe("rankPlacesByCountry", () => {
  const mixed = parsePlaceResults(
    photonBody([
      clockTower("Charlottesville", "US", -78.5),
      clockTower("Auckland", "NZ", 174.77),
      clockTower("Boston", "US", -71.06),
      clockTower("Dunedin", "NZ", 170.5),
    ]),
  );

  it("lists the Organisation's country first and keeps Photon's order within each group", () => {
    expect(rankPlacesByCountry(mixed, "NZ").map((place) => place.label)).toEqual([
      "Clock Tower, Auckland",
      "Clock Tower, Dunedin",
      "Clock Tower, Charlottesville",
      "Clock Tower, Boston",
    ]);
  });

  it("keeps Photon's order when nothing matches the country, and drops the country code", () => {
    expect(rankPlacesByCountry(mixed, "AU")).toEqual(
      mixed.map(({ latitude, longitude, label }) => ({ latitude, longitude, label })),
    );
  });

  it("returns no more than the dashboard's result count", () => {
    const many = parsePlaceResults(
      photonBody(
        Array.from({ length: PLACE_CANDIDATE_LIMIT }, (_, index) =>
          clockTower(`Town ${index}`, index === PLACE_CANDIDATE_LIMIT - 1 ? "NZ" : "US", index),
        ),
      ),
    );

    const ranked = rankPlacesByCountry(many, "NZ");

    expect(ranked).toHaveLength(PLACE_RESULT_LIMIT);
    expect(ranked[0]?.label).toBe(`Clock Tower, Town ${PLACE_CANDIDATE_LIMIT - 1}`);
  });
});

describe("URL building", () => {
  it("encodes the query and asks for English results", () => {
    const url = new URL(buildPlaceSearchUrl("Symonds Street"));

    expect(url.origin + url.pathname).toBe("https://photon.komoot.io/api/");
    expect(url.searchParams.get("q")).toBe("Symonds Street");
    expect(url.searchParams.get("limit")).toBe(String(PLACE_CANDIDATE_LIMIT));
    expect(url.searchParams.get("lang")).toBe("en");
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

import { Result } from "effect";
import { describe, expect, it } from "vite-plus/test";
import {
  PLACE_CANDIDATE_LIMIT,
  PLACE_LABEL_MAX_CHARS,
  PLACE_QUERY_MAX_CHARS,
  PLACE_RESULT_LIMIT,
} from "@/shared/limits";
import {
  PhotonResponseError,
  PlaceQueryError,
  buildPlaceSearchUrl,
  isValidCoordinates,
  normalisePlaceQuery,
  parsePlaceResults,
  rankPlacesByCountry,
} from "@/convex/lib/geo";
import { JsonParseError } from "@/shared/json";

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

function places(body: string) {
  return Result.getOrThrow(parsePlaceResults(body));
}

describe("parsePlaceResults", () => {
  it("maps Photon's [longitude, latitude] to latitude and longitude and builds labels", () => {
    expect(places(photonBody([engineering, queenStreet]))).toEqual([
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

    const deduplicated = places(photonBody([queenStreet, queenStreet, repeated]));

    expect(deduplicated.map((place) => place.label)).toEqual([
      "1 Queen Street, Auckland CBD, Auckland, New Zealand / Aotearoa",
      "1 Queen Street, Auckland, New Zealand / Aotearoa",
    ]);
  });

  it("drops features whose coordinates are outside the map", () => {
    const invalid = photonFeature({
      coordinates: [200, 95],
      properties: { name: "Nowhere" },
    });

    expect(places(photonBody([invalid, engineering]))).toEqual([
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

    const capped = places(photonBody(features));

    expect(capped).toHaveLength(PLACE_CANDIDATE_LIMIT);
    expect(capped.every((place) => place.label.length <= PLACE_LABEL_MAX_CHARS)).toBe(true);
  });

  it("reads Photon's countrycode in upper case", () => {
    const tower = photonFeature({
      coordinates: [174.7689, -36.8509],
      properties: { name: "Clock Tower", city: "Auckland", countrycode: "nz" },
    });

    expect(places(photonBody([tower]))[0]?.countryCode).toBe("NZ");
  });

  it("skips features that are not Photon places", () => {
    expect(places(JSON.stringify({ features: [{ geometry: null }, engineering] }))).toHaveLength(1);
  });

  it("returns a typed error for a body that is not a JSON feature collection", () => {
    const notJson = parsePlaceResults("not json");
    const notJsonFailure = Result.isFailure(notJson) ? notJson.failure : null;

    expect(notJsonFailure).toBeInstanceOf(PhotonResponseError);
    expect(notJsonFailure).toMatchObject({ operation: "parsePlaceResults", reason: "InvalidJson" });
    expect(notJsonFailure?.cause).toBeInstanceOf(JsonParseError);

    for (const body of ["{}", JSON.stringify({ features: "not an array" })]) {
      const parsed = parsePlaceResults(body);

      expect(Result.isFailure(parsed) ? parsed.failure : null).toMatchObject({
        reason: "InvalidShape",
      });
    }
  });
});

describe("rankPlacesByCountry", () => {
  const mixed = places(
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
    const many = places(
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
    expect(normalisePlaceQuery("  Symonds   Street \n Auckland ")).toEqual(
      Result.succeed("Symonds Street Auckland"),
    );
  });

  it("returns a typed error for queries outside the provider's limits", () => {
    const short = normalisePlaceQuery(" a ");
    const shortFailure = Result.isFailure(short) ? short.failure : null;

    expect(shortFailure).toBeInstanceOf(PlaceQueryError);
    expect(shortFailure).toMatchObject({
      operation: "normalisePlaceQuery",
      reason: "TooShort",
      length: 1,
    });

    const long = normalisePlaceQuery("a".repeat(PLACE_QUERY_MAX_CHARS + 1));

    expect(Result.isFailure(long) ? long.failure : null).toMatchObject({
      reason: "TooLong",
      length: PLACE_QUERY_MAX_CHARS + 1,
    });
  });
});

describe("isValidCoordinates", () => {
  it("accepts coordinates on the map", () => {
    expect(isValidCoordinates(-36.85, 174.76)).toBe(true);
    expect(isValidCoordinates(-90, -180)).toBe(true);
    expect(isValidCoordinates(90, 180)).toBe(true);
  });

  it("rejects coordinates off the map or not finite", () => {
    for (const [latitude, longitude] of [
      [91, 0],
      [-91, 0],
      [0, 181],
      [0, -181],
      [Number.NaN, 0],
      [0, Number.POSITIVE_INFINITY],
    ] satisfies [number, number][]) {
      expect(isValidCoordinates(latitude, longitude)).toBe(false);
    }
  });
});

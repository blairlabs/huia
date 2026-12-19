import { Effect, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { PhotonResponseError } from "@/convex/lib/geo";
import { PhotonRequestError, PlaceSearch, placeSearchLayer } from "@/convex/lib/placeSearch";

afterEach(() => {
  vi.unstubAllGlobals();
});

function respondWith(reply: () => Response | Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(reply));
}

async function search(query: string) {
  return await Effect.runPromise(
    PlaceSearch.pipe(
      Effect.flatMap((places) => places.search(query)),
      Effect.provide(placeSearchLayer),
      Effect.result,
    ),
  );
}

async function searchFailure(query: string) {
  const searched = await search(query);

  return Result.isFailure(searched) ? searched.failure : null;
}

test("a Photon feature collection becomes Location candidates", async () => {
  respondWith(() =>
    Response.json({
      features: [
        {
          geometry: { coordinates: [174.7693, -36.8525] },
          properties: { name: "Engineering 405", city: "Auckland", countrycode: "nz" },
        },
      ],
    }),
  );

  expect(await search("Engineering 405")).toEqual(
    Result.succeed([
      {
        latitude: -36.8525,
        longitude: 174.7693,
        label: "Engineering 405, Auckland",
        countryCode: "NZ",
      },
    ]),
  );
});

test("an unreachable Photon is a typed network error that keeps its cause", async () => {
  const cause = new TypeError("fetch failed");
  respondWith(async () => await Promise.reject(cause));

  const failure = await searchFailure("Auckland");

  expect(failure).toBeInstanceOf(PhotonRequestError);
  expect(failure).toMatchObject({ operation: "searchPlaces", reason: "Network", cause });
});

test("a non-2xx Photon answer is a typed HTTP status error", async () => {
  respondWith(() => new Response("busy", { status: 503 }));

  const failure = await searchFailure("Auckland");

  expect(failure).toBeInstanceOf(PhotonRequestError);
  expect(failure).toMatchObject({ reason: "HttpStatus", status: 503 });
});

test("a Photon body that is not a feature collection is a typed response error", async () => {
  respondWith(() => new Response("<html>maintenance</html>", { status: 200 }));

  const failure = await searchFailure("Auckland");

  expect(failure).toBeInstanceOf(PhotonResponseError);
  expect(failure).toMatchObject({ operation: "parsePlaceResults", reason: "InvalidJson" });
});

test("a body that cannot be read is a typed read error", async () => {
  const cause = new TypeError("body stream already read");

  respondWith(() => {
    const response = new Response("{}", { status: 200 });
    vi.spyOn(response, "text").mockRejectedValue(cause);

    return response;
  });

  expect(await searchFailure("Auckland")).toMatchObject({ reason: "ReadBody", cause });
});

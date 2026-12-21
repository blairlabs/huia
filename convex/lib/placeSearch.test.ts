import { Effect, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { PhotonResponseError } from "@/convex/lib/geo";
import { OUTBOUND_USER_AGENT } from "@/convex/lib/outboundUserAgent";
import {
  PhotonRequestError,
  PlaceSearch,
  placeSearchLayer,
  placeSearchTestLayer,
} from "@/convex/lib/placeSearch";

afterEach(() => {
  vi.unstubAllGlobals();
});

function respondWith(reply: () => Response | Promise<Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => await reply()),
  );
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

test("a non-2xx Photon answer aborts its request instead of leaving the body unread", async () => {
  const signals: AbortSignal[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn<(url: URL, init: RequestInit) => Promise<Response>>(async (_url, init) => {
      if (init.signal) signals.push(init.signal);

      return await Promise.resolve(new Response(new ReadableStream(), { status: 502 }));
    }),
  );

  expect(await searchFailure("Auckland")).toMatchObject({ reason: "HttpStatus", status: 502 });
  expect(signals.map((signal) => signal.aborted)).toEqual([true]);
});

test("a Photon body that is not a feature collection is a typed response error", async () => {
  respondWith(() => new Response("<html>maintenance</html>", { status: 200 }));

  const failure = await searchFailure("Auckland");

  expect(failure).toBeInstanceOf(PhotonResponseError);
  expect(failure).toMatchObject({ operation: "parsePlaceResults", reason: "InvalidJson" });
});

test("a body that cannot be read is a typed read error", async () => {
  const cause = new TypeError("connection reset");

  respondWith(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(cause);
          },
        }),
        { status: 200 },
      ),
  );

  expect(await searchFailure("Auckland")).toMatchObject({ reason: "ReadBody", cause });
});

test("a body over the byte cap is a typed too-large error", async () => {
  respondWith(() => new Response("x".repeat(1024 * 1024 + 1), { status: 200 }));

  const failure = await searchFailure("Auckland");

  expect(failure).toBeInstanceOf(PhotonRequestError);
  expect(failure).toMatchObject({ reason: "TooLarge" });
});

test("Photon is asked for JSON with Huia's User-Agent and no trace headers", async () => {
  const fetch = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>(
    async () => await Promise.resolve(Response.json({ features: [] })),
  );

  vi.stubGlobal("fetch", fetch);

  await search("Auckland");

  const init = fetch.mock.calls[0]?.[1];
  const headers = new Headers(init?.headers);

  expect(headers.get("user-agent")).toBe(OUTBOUND_USER_AGENT);
  expect(headers.get("accept")).toBe("application/json");
  expect(headers.has("traceparent")).toBe(false);
  expect(headers.has("b3")).toBe(false);
});

test("the test layer matches Locations without the network", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);

  const places = await Effect.runPromise(
    PlaceSearch.pipe(
      Effect.flatMap((placeSearch) => placeSearch.search("auckland")),
      Effect.provide(placeSearchTestLayer),
    ),
  );

  expect(places.map((place) => place.label)).toEqual([
    "Engineering 405, Auckland",
    "Auckland Domain, Auckland",
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

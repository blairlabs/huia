import { afterEach, expect, it, vi } from "@effect/vitest";
import { Effect } from "effect";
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

function search(query: string) {
  return PlaceSearch.pipe(
    Effect.flatMap((places) => places.search(query)),
    Effect.provide(placeSearchLayer),
  );
}

it.effect("a Photon feature collection becomes Location candidates", () =>
  Effect.gen(function* () {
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

    expect(yield* search("Engineering 405")).toEqual([
      {
        latitude: -36.8525,
        longitude: 174.7693,
        label: "Engineering 405, Auckland",
        countryCode: "NZ",
      },
    ]);
  }),
);

it.effect("an unreachable Photon is a typed network error that keeps its cause", () =>
  Effect.gen(function* () {
    const cause = new TypeError("fetch failed");
    respondWith(async () => await Promise.reject(cause));

    const failure = yield* Effect.flip(search("Auckland"));

    expect(failure).toBeInstanceOf(PhotonRequestError);
    expect(failure).toMatchObject({ operation: "searchPlaces", reason: "Network", cause });
  }),
);

it.effect(
  "a non-2xx Photon answer is a typed HTTP status error that aborts its unread request",
  () =>
    Effect.gen(function* () {
      const signals: AbortSignal[] = [];

      vi.stubGlobal(
        "fetch",
        vi.fn<(url: URL, init: RequestInit) => Promise<Response>>(async (_url, init) => {
          if (init.signal) signals.push(init.signal);

          return await Promise.resolve(new Response(new ReadableStream(), { status: 502 }));
        }),
      );

      const failure = yield* Effect.flip(search("Auckland"));

      expect(failure).toBeInstanceOf(PhotonRequestError);
      expect(failure).toMatchObject({ reason: "HttpStatus", status: 502 });
      expect(signals.map((signal) => signal.aborted)).toEqual([true]);
    }),
);

it.effect("a Photon body that is not a feature collection is a typed response error", () =>
  Effect.gen(function* () {
    respondWith(() => new Response("<html>maintenance</html>", { status: 200 }));

    const failure = yield* Effect.flip(search("Auckland"));

    expect(failure).toBeInstanceOf(PhotonResponseError);
    expect(failure).toMatchObject({ operation: "parsePlaceResults", reason: "InvalidJson" });
  }),
);

it.effect("a body that cannot be read is a typed read error", () =>
  Effect.gen(function* () {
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

    expect(yield* Effect.flip(search("Auckland"))).toMatchObject({ reason: "ReadBody", cause });
  }),
);

it.effect("a body over the byte cap is a typed too-large error", () =>
  Effect.gen(function* () {
    respondWith(() => new Response("x".repeat(1024 * 1024 + 1), { status: 200 }));

    const failure = yield* Effect.flip(search("Auckland"));

    expect(failure).toBeInstanceOf(PhotonRequestError);
    expect(failure).toMatchObject({ reason: "TooLarge" });
  }),
);

it.effect("Photon is asked for JSON with Huia's User-Agent and no trace headers", () =>
  Effect.gen(function* () {
    const fetch = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>(
      async () => await Promise.resolve(Response.json({ features: [] })),
    );

    vi.stubGlobal("fetch", fetch);

    yield* search("Auckland");

    const init = fetch.mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);

    expect(headers.get("user-agent")).toBe(OUTBOUND_USER_AGENT);
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.has("traceparent")).toBe(false);
    expect(headers.has("b3")).toBe(false);
  }),
);

it.effect("the test layer matches Locations without the network", () =>
  Effect.gen(function* () {
    const fetch = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetch);

    const places = yield* PlaceSearch.pipe(
      Effect.flatMap((placeSearch) => placeSearch.search("auckland")),
      Effect.provide(placeSearchTestLayer),
    );

    expect(places.map((place) => place.label)).toEqual([
      "Engineering 405, Auckland",
      "Auckland Domain, Auckland",
    ]);
    expect(fetch).not.toHaveBeenCalled();
  }),
);

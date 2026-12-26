import { afterAll, expect, it, vi } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { api } from "@/convex/_generated/api";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const {
  ConvexPublicClient,
  ConvexQueryError,
  convexPublicClientTestLayer,
  convexQueryErrorStatus,
  makeConvexPublicClient,
} = await import("@/lib/convex-public-client");

const { fetchEventFeed } = await import("@/features/organization/fetch-event-feed");

/** Leaves the env stubbed above to no later test file in this worker. */
afterAll(() => {
  vi.unstubAllEnvs();
});

function sitemapFailure(fetchConvex: typeof globalThis.fetch) {
  return Effect.flatMap(ConvexPublicClient, (convex) =>
    convex.query(api.organizations.getSitemap),
  ).pipe(
    Effect.flip,
    Effect.provide(Layer.effect(ConvexPublicClient, makeConvexPublicClient(fetchConvex))),
  );
}

function answering(response: () => Response): typeof globalThis.fetch {
  return async () => await Promise.resolve(response());
}

it.effect("a query Convex cannot be reached for fails as unavailable", () =>
  Effect.gen(function* () {
    const failure = yield* sitemapFailure(
      async () => await Promise.reject(new TypeError("fetch failed")),
    );

    expect(failure).toBeInstanceOf(ConvexQueryError);
    expect(failure).toMatchObject({
      reason: "Unavailable",
      functionName: "organizations:getSitemap",
    });
    expect(convexQueryErrorStatus(failure)).toBe(503);
  }),
);

it.effect("a query Convex answers with a 5xx fails as unavailable", () =>
  Effect.gen(function* () {
    const failure = yield* sitemapFailure(
      answering(() => new Response("Bad gateway", { status: 502 })),
    );

    expect(failure).toMatchObject({ reason: "Unavailable" });
    expect(convexQueryErrorStatus(failure)).toBe(503);
  }),
);

it.effect("a 5xx whose body cannot be read still fails as unavailable", () =>
  Effect.gen(function* () {
    const droppedBody = new ReadableStream({
      start: (controller) => {
        controller.error(new TypeError("terminated"));
      },
    });

    const failure = yield* sitemapFailure(
      answering(() => new Response(droppedBody, { status: 502 })),
    );

    expect(failure).toMatchObject({ reason: "Unavailable" });
    expect(convexQueryErrorStatus(failure)).toBe(503);
  }),
);

it.effect("a query Convex refuses with a 4xx fails as rejected", () =>
  Effect.gen(function* () {
    const failure = yield* sitemapFailure(
      answering(() => new Response("No such deployment", { status: 404 })),
    );

    expect(failure).toMatchObject({ reason: "Rejected" });
    expect(failure.message).not.toContain("retry");
    expect(convexQueryErrorStatus(failure)).toBe(500);
  }),
);

it.effect("a query that throws a plain error fails as rejected", () =>
  Effect.gen(function* () {
    const failure = yield* sitemapFailure(
      answering(() =>
        Response.json({ status: "error", errorMessage: "Server Error" }, { status: 560 }),
      ),
    );

    expect(failure).toMatchObject({ reason: "Rejected" });
    expect(failure.message).not.toContain("VITE_CONVEX_URL");
    expect(convexQueryErrorStatus(failure)).toBe(500);
  }),
);

it.effect(
  "an unreadable reply from Convex fails as rejected without claiming the query threw",
  () =>
    Effect.gen(function* () {
      const failure = yield* sitemapFailure(
        answering(() => new Response("<html>not json</html>", { status: 200 })),
      );

      expect(failure).toMatchObject({ reason: "Rejected" });
      expect(failure.message).not.toContain("threw");
      expect(convexQueryErrorStatus(failure)).toBe(500);
    }),
);

it.effect("a query that throws a ConvexError fails as rejected", () =>
  Effect.gen(function* () {
    const failure = yield* sitemapFailure(
      answering(() =>
        Response.json(
          { status: "error", errorMessage: "Not allowed", errorData: "Not allowed" },
          { status: 560 },
        ),
      ),
    );

    expect(failure).toBeInstanceOf(ConvexQueryError);
    expect(failure).toMatchObject({ reason: "Rejected", functionName: "organizations:getSitemap" });
    expect(convexQueryErrorStatus(failure)).toBe(500);
  }),
);

it.effect("the Event feed fails with the query failure when Convex is unreachable", () =>
  Effect.gen(function* () {
    const failure = yield* fetchEventFeed(0).pipe(
      Effect.flip,
      Effect.provide(convexPublicClientTestLayer),
    );

    expect(failure).toBeInstanceOf(ConvexQueryError);
    expect(failure).toMatchObject({
      reason: "Unavailable",
      functionName: "organizations:getEventFeed",
    });
  }),
);

it.effect("a query's own log lines are not copied to the web server's logs", () =>
  Effect.gen(function* () {
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});

    yield* sitemapFailure(
      answering(() =>
        Response.json({ status: "error", errorMessage: "Server Error", logLines: ["[WARN] 'x'"] }),
      ),
    );

    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  }),
);

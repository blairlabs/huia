import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const {
  ConvexPublicClient,
  ConvexQueryError,
  convexPublicClientLayer,
  convexPublicClientTestLayer,
} = await import("@/lib/convex-public-client");

const { fetchEventFeed } = await import("@/features/organization/fetch-event-feed");

afterEach(() => {
  vi.unstubAllGlobals();
});

async function sitemapFailure() {
  return await Effect.runPromise(
    Effect.flatMap(ConvexPublicClient, (convex) => convex.query(api.organizations.getSitemap)).pipe(
      Effect.flip,
      Effect.provide(convexPublicClientLayer),
    ),
  );
}

test("a query Convex cannot be reached for fails as unavailable", async () => {
  const cause = new TypeError("fetch failed");

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => await Promise.reject(cause)),
  );

  const failure = await sitemapFailure();

  expect(failure).toBeInstanceOf(ConvexQueryError);
  expect(failure).toMatchObject({
    reason: "Unavailable",
    functionName: "organizations:getSitemap",
    cause,
  });
});

test("a query that throws a ConvexError fails as rejected", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json({ status: "error", errorMessage: "Not allowed", errorData: "Not allowed" }),
      ),
    ),
  );

  const failure = await sitemapFailure();

  expect(failure).toBeInstanceOf(ConvexQueryError);
  expect(failure).toMatchObject({ reason: "Rejected", functionName: "organizations:getSitemap" });
});

test("the Event feed fails with the query failure when Convex is unreachable", async () => {
  const failure = await Effect.runPromise(
    fetchEventFeed(0).pipe(Effect.flip, Effect.provide(convexPublicClientTestLayer)),
  );

  expect(failure).toBeInstanceOf(ConvexQueryError);
  expect(failure).toMatchObject({
    reason: "Unavailable",
    functionName: "organizations:getEventFeed",
  });
});

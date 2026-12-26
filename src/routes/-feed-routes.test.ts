import { afterAll, afterEach, expect, test, vi } from "vite-plus/test";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { Route: eventsRss } = await import("@/routes/events[.]rss");
const { Route: eventsJson } = await import("@/routes/events[.]json");
const { Route: sitemapXml } = await import("@/routes/sitemap[.]xml");

function feedContext<Path extends string>(pathname: Path) {
  return {
    request: new Request(new URL(pathname, "http://localhost:3000")),
    pathname,
    params: {},
    context: undefined,
    next: () => {
      throw new Error("A feed route never calls next");
    },
  };
}

type FeedResult = Response | undefined | { readonly isNext: true };

async function get<Context>(
  handlers:
    | { readonly GET?: (context: Context) => FeedResult | Promise<FeedResult> }
    | ((options: never) => object)
    | undefined,
  context: Context,
) {
  vi.spyOn(console, "error").mockImplementation(() => undefined);

  if (handlers === undefined || !("GET" in handlers) || handlers.GET === undefined) {
    throw new Error("The feed route has no GET handler");
  }

  const response = await handlers.GET(context);

  if (response === undefined || "isNext" in response) {
    throw new Error("The feed route did not answer with a Response");
  }

  return response;
}

const feedRoutes = [
  [
    "/events.rss",
    async () => await get(eventsRss.options.server?.handlers, feedContext("/events.rss")),
  ],
  [
    "/events.json",
    async () => await get(eventsJson.options.server?.handlers, feedContext("/events.json")),
  ],
  [
    "/sitemap.xml",
    async () => await get(sitemapXml.options.server?.handlers, feedContext("/sitemap.xml")),
  ],
] as const;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Leaves the env stubbed above to no later test file in this worker. */
afterAll(() => {
  vi.unstubAllEnvs();
});

test.each(feedRoutes)(
  "%s answers a Convex rejection with 500 and no retry advice",
  async (_, getFeed) => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() =>
        Promise.resolve(
          Response.json(
            {
              status: "error",
              errorMessage: "Input is too long",
              errorData: "Input is too long",
            },
            { status: 560 },
          ),
        ),
      ),
    );

    const response = await getFeed();

    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/try again/i);
  },
);

test.each(feedRoutes)("%s answers an unreachable deployment with 503", async (_, getFeed) => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => await Promise.reject(new TypeError("fetch failed"))),
  );

  const response = await getFeed();

  expect(response.status).toBe(503);
  expect(await response.text()).toMatch(/try again later/i);
});

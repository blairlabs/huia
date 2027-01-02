import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { getSsrStatus } from "@tanstack/react-router/ssr/server";
import { Redacted } from "effect";
import { expect, test, vi } from "vite-plus/test";
import type { EarlyQuery, RouterContext } from "@/lib/router-context";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { routeTree } = await import("@/routeTree.gen");
const { Route: dashboardRoute } = await import("@/routes/dashboard/route");

dashboardRoute.options.beforeLoad = undefined;

/** Renders the dashboard page at `path` on the server, as far as its loaders, for a browser with a session or without one. */
async function openOnServer(path: string, { hasSession = true }: { hasSession?: boolean } = {}) {
  const sent = vi.fn<() => Promise<never[]>>(() => Promise.resolve([]));

  const context: RouterContext = {
    queryClient: new QueryClient({ defaultOptions: { queries: { queryFn: sent } } }),
    pageConvexToken: hasSession ? { pending: Promise.resolve(Redacted.make("token")) } : {},
    earlyQueries: [],
    dashboardLoads: {},
  };

  const router = createRouter({
    routeTree,
    context,
    isServer: true,
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  await router.load();

  return { router, sent, earlyQueries: context.earlyQueries };
}

const { router: anyRouter } = await openOnServer("/dashboard");

const PAGES = new Set(
  Object.keys(anyRouter.routesByPath)
    .filter((path) => path.startsWith("/dashboard"))
    .map((path) => path.replaceAll("$", "").replace(/\/$/, "")),
);

const ask = (name: string, args: EarlyQuery["args"] = {}): EarlyQuery => ({ name, args });

const EVENT = { eventId: "event" };

const ORGANIZATION = ask("organizations:get");

const EVENT_DETAILS = ask("events/queries:getById", EVENT);

test.each([...PAGES])(
  "the server render of %s lists queries for the browser and sends none",
  async (path) => {
    const { router, sent, earlyQueries } = await openOnServer(path);

    expect(getSsrStatus(router)).toBe(200);
    expect(earlyQueries).not.toEqual([]);
    expect(sent).not.toHaveBeenCalled();
  },
);

test.each([
  [
    "a table in its normal view: its first rows too",
    "/participants",
    [
      EVENT_DETAILS,
      ask("participantFields:listForParticipantTable", EVENT),
      ask("organizations:getPublicPage"),
      ask("registrations:listPage", {
        ...EVENT,
        sort: "registered",
        order: "desc",
        paginationOpts: { cursor: null, numItems: 50 },
      }),
    ],
  ],
  [
    "a loader with a second step: only the first",
    "",
    [
      EVENT_DETAILS,
      ORGANIZATION,
      ask("analytics:forEvent", EVENT),
      ask("checkouts/lifecycle:refundFailuresForEvent", EVENT),
    ],
  ],
  [
    "a page inside a layout: the layout's and its own",
    "/settings/registration",
    [ORGANIZATION, EVENT_DETAILS, ask("participantFields:listForEvent", EVENT)],
  ],
  [
    "a page that asks for what its layout does: both",
    "/settings/discounts",
    [ORGANIZATION, EVENT_DETAILS, EVENT_DETAILS, ask("discountCodes:listForEvent", EVENT)],
  ],
])("the server render lists, for %s", async (_what, page, expected) => {
  const { earlyQueries } = await openOnServer(`/dashboard/events/event${page}`);

  expect(earlyQueries).toEqual(expected);
});

test.each(["participants", "payments", "waitlist"])(
  "the server render of %s in another order leaves only its rows for the page to ask for",
  async (table) => {
    const path = `/dashboard/events/event/${table}`;
    const normal = await openOnServer(path);
    const sorted = await openOnServer(`${path}?order=asc`);
    const withoutRows = normal.earlyQueries.filter(({ name }) => !name.endsWith(":listPage"));

    expect(withoutRows).toHaveLength(normal.earlyQueries.length - 1);
    expect(sorted.earlyQueries).toEqual(withoutRows);
  },
);

test("the server render lists nothing for a browser without a session", async () => {
  const { sent, earlyQueries } = await openOnServer("/dashboard", { hasSession: false });

  expect(earlyQueries).toEqual([]);
  expect(sent).not.toHaveBeenCalled();
});

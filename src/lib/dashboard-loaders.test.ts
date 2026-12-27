import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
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

const CAMPAIGN = { ...EVENT, campaignId: "campaignId" };

const FIRST_ROWS = { cursor: null, numItems: 50 };

const NEWEST_PAGE = { order: "desc", paginationOpts: FIRST_ROWS };

const ORGANIZATION = ask("organizations:get");

const ORGANIZATION_PAGE = ask("organizations:getPublicPage");

const EVENT_DETAILS = ask("events/queries:getById", EVENT);

/** What each page asks for early. A page missing here fails, and so does a query added to or lost from its loader. */
const PAGE_QUERIES = new Map<string, EarlyQuery[]>(
  Object.entries({
    "/dashboard": [
      ORGANIZATION,
      ask("events/queries:workingSetForOrg"),
      ask("analytics:dailyRegistrationsForOrg"),
    ],
    "/dashboard/settings": [ORGANIZATION],
    "/dashboard/settings/account": [ask("users:current")],
    "/dashboard/settings/ai-assistants": [ORGANIZATION, ask("oauthGrants:listMine")],
    "/dashboard/settings/allowlist": [ORGANIZATION, ask("allowlist:getSettings")],
    "/dashboard/settings/audit-log": [
      ORGANIZATION_PAGE,
      ORGANIZATION,
      ask("auditLog:listPage", { filters: { order: "desc" }, paginationOpts: FIRST_ROWS }),
    ],
    "/dashboard/settings/branding": [ORGANIZATION],
    "/dashboard/settings/links": [ORGANIZATION],
    "/dashboard/settings/notifications": [ORGANIZATION, ask("notifications/manage:list")],
    "/dashboard/settings/notifications/notificationId": [ask("notifications/manage:list")],
    "/dashboard/settings/notifications/new": [ask("notifications/manage:list")],
    "/dashboard/access": [ask("users:current"), ask("memberships:listPeople")],
    "/dashboard/events": [ORGANIZATION, ask("events/queries:listForOrg")],
    "/dashboard/events/event/badges": [
      ORGANIZATION,
      EVENT_DETAILS,
      ask("badges:getTemplate", EVENT),
      ask("participantFields:listForParticipantTable", EVENT),
      ask("registrations:listPage", { ...EVENT, sort: "registered", ...NEWEST_PAGE }),
    ],
    "/dashboard/events/event/check-in": [EVENT_DETAILS],
    "/dashboard/events/event/communications": [
      ORGANIZATION_PAGE,
      EVENT_DETAILS,
      ask("communications/campaigns:listForEvent", EVENT),
    ],
    "/dashboard/events/event/communications/campaignId": [
      ORGANIZATION_PAGE,
      EVENT_DETAILS,
      ask("communications/campaigns:getCampaign", CAMPAIGN),
      ask("communications/campaigns:getCampaignBreadcrumb", CAMPAIGN),
    ],
    "/dashboard/events/event/communications/new": [
      EVENT_DETAILS,
      ORGANIZATION,
      ask("communications/campaigns:composeData", EVENT),
    ],
    "/dashboard/events/event/participants": [
      EVENT_DETAILS,
      ask("participantFields:listForParticipantTable", EVENT),
      ORGANIZATION_PAGE,
      ask("registrations:listPage", { ...EVENT, sort: "registered", ...NEWEST_PAGE }),
    ],
    "/dashboard/events/event/payments": [
      EVENT_DETAILS,
      ORGANIZATION_PAGE,
      ask("payments:listPage", { ...EVENT, ...NEWEST_PAGE }),
    ],
    "/dashboard/events/event/settings": [ORGANIZATION, EVENT_DETAILS],
    "/dashboard/events/event/settings/check-in": [ORGANIZATION, EVENT_DETAILS],
    "/dashboard/events/event/settings/discounts": [
      ORGANIZATION,
      EVENT_DETAILS,
      EVENT_DETAILS,
      ask("discountCodes:listForEvent", EVENT),
    ],
    "/dashboard/events/event/settings/lifecycle": [ORGANIZATION, EVENT_DETAILS],
    "/dashboard/events/event/settings/pricing": [ORGANIZATION, EVENT_DETAILS],
    "/dashboard/events/event/settings/registration": [
      ORGANIZATION,
      EVENT_DETAILS,
      ask("participantFields:listForEvent", EVENT),
    ],
    "/dashboard/events/event/settings/waitlist": [ORGANIZATION, EVENT_DETAILS],
    "/dashboard/events/event/waitlist": [
      EVENT_DETAILS,
      ORGANIZATION_PAGE,
      ask("waitlist:listPage", { ...EVENT, sort: "joined", ...NEWEST_PAGE }),
    ],
    "/dashboard/events/event": [
      EVENT_DETAILS,
      ORGANIZATION,
      ask("analytics:forEvent", EVENT),
      ask("checkouts/lifecycle:refundFailuresForEvent", EVENT),
    ],
  }),
);

test.each([...PAGES])(
  "the server render of %s lists its queries without sending any",
  async (path) => {
    const { sent, earlyQueries } = await openOnServer(path);

    expect(earlyQueries).toEqual(PAGE_QUERIES.get(path));
    expect(sent).not.toHaveBeenCalled();
  },
);

test.each(["participants", "payments", "waitlist"])(
  "the server render of %s in another order leaves its rows for the page to ask for",
  async (table) => {
    const path = `/dashboard/events/event/${table}`;
    const { earlyQueries } = await openOnServer(`${path}?order=asc`);

    expect(earlyQueries).toEqual(
      PAGE_QUERIES.get(path)?.filter(({ name }) => !name.endsWith(":listPage")),
    );
  },
);

test("the server render lists nothing for a browser without a session", async () => {
  const { sent, earlyQueries } = await openOnServer("/dashboard", { hasSession: false });

  expect(earlyQueries).toEqual([]);
  expect(sent).not.toHaveBeenCalled();
});

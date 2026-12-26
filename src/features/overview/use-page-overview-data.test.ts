import { convexQuery } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { act, StrictMode } from "react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { usePageOverviewData } from "@/features/overview/use-page-overview-data";
import type {
  PageOverviewData,
  StreamedPageOverviewData,
} from "@/features/overview/use-page-overview-data";
import { organizationQuery } from "@/lib/convex-queries";
import type { OrgDoc } from "@/lib/convex-queries";
import { renderHook } from "@/lib/render-hook-test-helper";
import { asId } from "@/shared/ids";

const JUST_BEFORE_MIDNIGHT = Date.UTC(2026, 0, 15, 10, 59, 59);
const TODAY = Date.UTC(2026, 0, 15);
const DAY = 86_400_000;

const ORG: OrgDoc = {
  _id: asId<"organizations">("org"),
  _creationTime: 0,
  name: "Wrenfield Commons",
  timeZone: "Pacific/Auckland",
  links: [],
  updatedAt: 0,
  iconUrl: null,
  logoUrl: null,
  iconPreview: null,
  logoPreview: null,
};

const PAGE_DATA: PageOverviewData = {
  user: {
    _id: asId<"users">("user"),
    _creationTime: 0,
    subject: "subject",
    email: "ana@example.com",
    nameCustomized: false,
    avatarCustomized: false,
    updatedAt: 0,
  },
  access: { kind: "member", role: "admin" },
  org: ORG,
  workingSet: { events: [], hasEvents: true },
  dailyRegistrations: { today: TODAY, days: [{ day: TODAY, count: 3 }] },
};

const accessKey = convexQuery(api.memberships.current).queryKey;
const orgKey = organizationQuery().queryKey;
const workingSetKey = convexQuery(api.events.queries.workingSetForOrg, {}).queryKey;

const dailyKey = (today: number) =>
  convexQuery(api.analytics.dailyRegistrationsForOrg, { today }).queryKey;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Opens the dashboard with `streamed`, and lets the data that has already arrived be used. */
async function openDashboard(streamed: StreamedPageOverviewData, queryClient = new QueryClient()) {
  const { pending } = streamed;
  const dashboard = renderHook(() => usePageOverviewData(streamed, queryClient));
  await act(async () => await pending);

  return { ...dashboard, queryClient };
}

test("the page's data fills the queries that have no result yet", async () => {
  vi.useFakeTimers({ now: JUST_BEFORE_MIDNIGHT, toFake: ["Date"] });

  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });

  expect(current()).toBe(true);
  expect(queryClient.getQueryData(accessKey)).toEqual(PAGE_DATA.access);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
  expect(queryClient.getQueryData(workingSetKey)).toEqual(PAGE_DATA.workingSet);
  expect(queryClient.getQueryData(dailyKey(TODAY))).toEqual([{ day: TODAY, count: 3 }]);
});

test("data that arrives late replaces neither a live result nor a live refusal", async () => {
  const queryClient = new QueryClient();
  const live = { events: [], hasEvents: false };
  queryClient.setQueryData(workingSetKey, live);

  await queryClient
    .query({
      queryKey: orgKey,
      queryFn: () => Promise.reject(new Error("You do not have access to this organisation")),
      retry: false,
    })
    .catch(() => undefined);

  await openDashboard({ pending: Promise.resolve(PAGE_DATA) }, queryClient);

  expect(queryClient.getQueryData(workingSetKey)).toEqual(live);
  expect(queryClient.getQueryData(orgKey)).toBeUndefined();
  expect(queryClient.getQueryState(orgKey)?.status).toBe("error");
});

test("a page rendered just before midnight and opened just after leaves today's registrations to the browser", async () => {
  vi.useFakeTimers({ now: JUST_BEFORE_MIDNIGHT + 1000, toFake: ["Date"] });

  const { queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });

  expect(queryClient.getQueryData(dailyKey(TODAY))).toBeUndefined();
  expect(queryClient.getQueryData(dailyKey(TODAY + DAY))).toBeUndefined();
  expect(queryClient.getQueryData(workingSetKey)).toEqual(PAGE_DATA.workingSet);
});

test("the page's data is used once, so a later visit never shows it again", async () => {
  const streamed: StreamedPageOverviewData = { pending: Promise.resolve(PAGE_DATA) };
  const firstVisit = await openDashboard(streamed);
  firstVisit.unmount();

  const { current, queryClient } = await openDashboard(streamed);

  expect(current()).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

test("a visit that starts before the first one's data has arrived never uses it", async () => {
  const pending = Promise.withResolvers<PageOverviewData>();
  const streamed: StreamedPageOverviewData = { pending: pending.promise };
  const queryClient = new QueryClient();
  renderHook(() => usePageOverviewData(streamed, queryClient)).unmount();
  const secondVisit = renderHook(() => usePageOverviewData(streamed, queryClient));

  await act(async () => {
    pending.resolve(PAGE_DATA);
    await pending.promise;
  });

  expect(secondVisit.current()).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

test("React's development remount of the first visit keeps the page's data", async () => {
  const pending = Promise.resolve(PAGE_DATA);
  const queryClient = new QueryClient();
  const streamed: StreamedPageOverviewData = { pending };
  const { current } = renderHook(() => usePageOverviewData(streamed, queryClient), StrictMode);
  await act(async () => await pending);

  expect(current()).toBe(true);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
});

test("a page whose data lacks the person keeps waiting for its Convex client", async () => {
  const { user: _user, ...withoutUser } = PAGE_DATA;
  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(withoutUser) });

  expect(current()).toBe(false);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
});

test("a helper, who is sent to the Events page, gets none of the overview's own data", async () => {
  const { queryClient } = await openDashboard({
    pending: Promise.resolve({ ...PAGE_DATA, access: { kind: "member", role: "helper" } }),
  });

  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
  expect(queryClient.getQueryData(workingSetKey)).toBeUndefined();
});

test("a page that streamed no data waits for its Convex client as before", async () => {
  const { current } = await openDashboard({});

  expect(current()).toBe(false);
});

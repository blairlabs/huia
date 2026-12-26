import { convexQuery } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { Redacted } from "effect";
import { act, StrictMode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type {
  PageOverviewData,
  StreamedPageOverviewData,
  usePageOverviewData as UsePageOverviewData,
} from "@/features/overview/use-page-overview-data";
import { organizationQuery } from "@/lib/convex-queries";
import type { authClient as AuthClient } from "@/lib/auth-client";
import type { OrgDoc } from "@/lib/convex-queries";
import { renderHook } from "@/lib/render-hook-test-helper";
import { asId } from "@/shared/ids";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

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

/** The session Better Auth answers with, or `null` for a browser that is signed out. */
let browserSession: string | null;

/** Holds back Better Auth's answers until it resolves. */
let sessionServer: Promise<void>;
let usePageOverviewData: typeof UsePageOverviewData;
let authClient: typeof AuthClient;

beforeEach(async () => {
  browserSession = "ana-first";
  sessionServer = Promise.resolve();

  vi.stubGlobal("fetch", async () => {
    await sessionServer;

    return Response.json(
      browserSession && { session: { id: browserSession }, user: { id: "user" } },
    );
  });

  vi.resetModules();
  ({ usePageOverviewData } = await import("@/features/overview/use-page-overview-data"));
  ({ authClient } = await import("@/lib/auth-client"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A Convex token made for the Better Auth session `sessionId`. */
const convexToken = (sessionId: string) =>
  Redacted.make(["header", btoa(JSON.stringify({ sessionId })), "signature"].join("."));

const mountDashboard = (
  streamed: StreamedPageOverviewData,
  queryClient: QueryClient,
  wrapper?: typeof StrictMode,
) =>
  renderHook(
    () =>
      usePageOverviewData({
        pageOverviewData: streamed,
        pageConvexToken: { value: convexToken("ana-first") },
        queryClient,
      }),
    wrapper,
  );

/** Opens the dashboard with `streamed`, and lets the data that has already arrived be used. */
async function openDashboard(streamed: StreamedPageOverviewData, queryClient = new QueryClient()) {
  const { pending } = streamed;
  const dashboard = mountDashboard(streamed, queryClient);
  await act(async () => await pending);

  return { ...dashboard, queryClient };
}

/** Waits until the browser knows the session Better Auth answers with. */
const sessionAnswered = () =>
  act(async () => {
    await vi.waitUntil(
      () => {
        const session = authClient.$store.atoms["session"]?.get();

        return !session.isRefetching && (session.data?.session.id ?? null) === browserSession;
      },
      { interval: 1 },
    );
  });

/** Has another tab sign in as `session`, or sign out, and announce it as Better Auth does. */
function announceSession(session: string | null) {
  browserSession = session;

  window.dispatchEvent(
    Object.assign(new Event("storage"), {
      key: "better-auth.message",
      newValue: JSON.stringify({ event: "session", data: { trigger: "getSession" } }),
    }),
  );
}

async function changeSessionInAnotherTab(session: string | null) {
  announceSession(session);
  await sessionAnswered();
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
  mountDashboard(streamed, queryClient).unmount();
  const secondVisit = mountDashboard(streamed, queryClient);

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
  const { current } = mountDashboard(streamed, queryClient, StrictMode);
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

test("the page keeps its data once the browser confirms the same session", async () => {
  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });
  await sessionAnswered();

  expect(current()).toBe(true);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
});

const SESSION_CHANGES: [string, (string | null)[]][] = [
  ["switches to another person", ["ben"]],
  ["signs out", [null]],
  ["signs out and signs the same person in again", [null, "ana-second"]],
  ["switches away and signs the same person in again", ["ben", "ana-second"]],
];

test.each(SESSION_CHANGES)(
  "data that arrives after another tab %s is never used",
  async (_change, sessions) => {
    const pending = Promise.withResolvers<PageOverviewData>();
    const queryClient = new QueryClient();
    const { current } = mountDashboard({ pending: pending.promise }, queryClient);
    await sessionAnswered();

    for (const session of sessions) await changeSessionInAnotherTab(session);

    await act(async () => {
      pending.resolve(PAGE_DATA);
      await pending.promise;
    });

    expect(current()).toBe(false);
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  },
);

test.each(SESSION_CHANGES)(
  "data already shown is dropped when another tab %s",
  async (_change, sessions) => {
    const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });
    await sessionAnswered();
    expect(current()).toBe(true);

    for (const session of sessions) await changeSessionInAnotherTab(session);

    expect(current()).toBe(false);
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  },
);

test("a switch before the browser first loads its session drops the page's data too", async () => {
  browserSession = "ben";
  const answer = Promise.withResolvers<void>();
  sessionServer = answer.promise;

  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });
  expect(current()).toBe(true);
  answer.resolve();
  await sessionAnswered();

  expect(current()).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

test("a page whose session has ended stays without its data while a new session loads", async () => {
  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });
  await changeSessionInAnotherTab(null);
  const answer = Promise.withResolvers<void>();
  sessionServer = answer.promise;

  await act(async () => {
    announceSession("ben");
    await vi.waitUntil(() => authClient.$store.atoms["session"]?.get().isPending === true, {
      interval: 1,
    });
  });

  expect(current()).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
  answer.resolve();
  await sessionAnswered();
});

test("a switch leaves the live results that replaced or preceded the page's data", async () => {
  const queryClient = new QueryClient();
  const live = { events: [], hasEvents: false };
  queryClient.setQueryData(workingSetKey, live);
  await openDashboard({ pending: Promise.resolve(PAGE_DATA) }, queryClient);
  await sessionAnswered();
  queryClient.setQueryData(orgKey, { ...ORG });

  await changeSessionInAnotherTab("ben");

  expect(queryClient.getQueryData(workingSetKey)).toEqual(live);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
  expect(queryClient.getQueryData(accessKey)).toBeUndefined();
});

test("leaving the dashboard removes the page's data that no live result replaced", async () => {
  const { unmount, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });
  unmount();

  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

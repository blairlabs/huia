import { convexQuery } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { useConvexAuth } from "convex/react";
import { act, StrictMode } from "react";
import type { FunctionComponent, PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type {
  PageOverviewData,
  StreamedPageOverviewData,
  usePageOverviewData as UsePageOverviewData,
} from "@/features/overview/use-page-overview-data";
import { organizationQuery } from "@/lib/convex-queries";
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

/** Holds back Better Auth's session answers until it resolves. */
let sessionServer: Promise<void>;
let tokenRequests: number;
let convexRefusesPageToken: boolean;
let usePageOverviewData: typeof UsePageOverviewData;
let PageAuthProvider: FunctionComponent<PropsWithChildren>;

const convexToken = (sessionId: string) =>
  ["header", btoa(JSON.stringify({ sessionId, iat: 0, exp: 900 })), "signature"].join(".");

/** A Convex connection that opens and never answers, except to refuse the first token it is sent if `convexRefusesPageToken`. */
class SilentConvexConnection {
  readyState = 0;
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number; reason: string }) => void;

  constructor() {
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
    }, 0);
  }

  send(message: string) {
    if (!convexRefusesPageToken || !message.includes('"Authenticate"')) return;

    convexRefusesPageToken = false;

    this.onmessage?.({
      data: JSON.stringify({
        type: "AuthError",
        error: "Invalid token",
        baseVersion: 0,
        authUpdateAttempted: true,
      }),
    });
  }

  close() {
    this.readyState = 3;
    this.onclose?.({ code: 1000, reason: "" });
  }
}

beforeEach(async () => {
  browserSession = "ana-first";
  sessionServer = Promise.resolve();
  tokenRequests = 0;
  convexRefusesPageToken = false;

  vi.stubGlobal("WebSocket", SilentConvexConnection);

  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);

    if (url.includes("/convex/token")) {
      tokenRequests += 1;

      return Response.json({ token: browserSession && convexToken(browserSession) });
    }

    await sessionServer;

    return Response.json(
      browserSession && { session: { id: browserSession }, user: { id: "user" } },
    );
  });

  vi.resetModules();
  ({ usePageOverviewData } = await import("@/features/overview/use-page-overview-data"));
  const { ConvexBetterAuthProvider } = await import("@convex-dev/better-auth/react");
  const { authClient } = await import("@/lib/auth-client");
  const { convex } = await import("@/lib/convex");

  PageAuthProvider = ({ children }) => (
    <ConvexBetterAuthProvider
      client={convex}
      authClient={authClient}
      initialToken={convexToken("ana-first")}
    >
      {children}
    </ConvexBetterAuthProvider>
  );
});

const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mountDashboard(
  streamed: StreamedPageOverviewData,
  queryClient: QueryClient,
  wrapper = PageAuthProvider,
) {
  const dashboard = renderHook(
    () => ({ ...useConvexAuth(), hasPageData: usePageOverviewData(streamed, queryClient) }),
    wrapper,
  );

  unmounts.push(dashboard.unmount);

  return dashboard;
}

/** Opens the dashboard with `streamed`, and lets the data that has already arrived be used. */
async function openDashboard(streamed: StreamedPageOverviewData, queryClient = new QueryClient()) {
  const { pending } = streamed;
  const dashboard = mountDashboard(streamed, queryClient);
  await act(async () => await pending);

  return { ...dashboard, queryClient };
}

/** Waits, letting React render, until `isDone`. */
const until = (isDone: () => boolean) =>
  act(async () => {
    await vi.waitUntil(isDone, { interval: 1, timeout: 3000 });
  });

/** Has another tab sign in as `session`, or sign out, and waits until the browser has acted on it. */
async function changeSessionInAnotherTab(session: string | null, hasActed: () => boolean) {
  browserSession = session;

  window.dispatchEvent(
    Object.assign(new Event("storage"), {
      key: "better-auth.message",
      newValue: JSON.stringify({ event: "session", data: { trigger: "getSession" } }),
    }),
  );

  await until(hasActed);
}

test("the page's data fills the queries that have no result yet", async () => {
  vi.useFakeTimers({ now: JUST_BEFORE_MIDNIGHT, toFake: ["Date"] });

  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });

  expect(current().hasPageData).toBe(true);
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

  expect(current().hasPageData).toBe(false);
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

  expect(secondVisit.current().hasPageData).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

test("React's development remount of the first visit keeps the page's data", async () => {
  const pending = Promise.resolve(PAGE_DATA);
  const queryClient = new QueryClient();
  const streamed: StreamedPageOverviewData = { pending };

  const { current } = mountDashboard(streamed, queryClient, ({ children }) => (
    <StrictMode>
      <PageAuthProvider>{children}</PageAuthProvider>
    </StrictMode>
  ));

  await act(async () => await pending);

  expect(current().hasPageData).toBe(true);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
});

test("a page whose data lacks the person keeps waiting for its Convex client", async () => {
  const { user: _user, ...withoutUser } = PAGE_DATA;
  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(withoutUser) });

  expect(current().hasPageData).toBe(false);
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

  expect(current().hasPageData).toBe(false);
});

test("the page keeps its data once the browser confirms the same session", async () => {
  const answer = Promise.withResolvers<void>();
  sessionServer = answer.promise;

  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });

  await act(async () => {
    answer.resolve();

    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  });

  expect(tokenRequests).toBe(0);
  expect(current().hasPageData).toBe(true);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
});

const TOKEN_CHANGES: [string, () => Promise<void>][] = [
  [
    "another tab switches to another person",
    () => changeSessionInAnotherTab("ben", () => tokenRequests === 1),
  ],
  [
    "another tab signs the same person in again",
    () => changeSessionInAnotherTab("ana-second", () => tokenRequests === 1),
  ],
  [
    "another tab switches away and back",
    async () => {
      await changeSessionInAnotherTab("ben", () => tokenRequests === 1);
      await changeSessionInAnotherTab("ana-second", () => tokenRequests === 2);
    },
  ],
];

test.each(TOKEN_CHANGES)("data that arrives after %s is never used", async (_change, change) => {
  const pending = Promise.withResolvers<PageOverviewData>();
  const queryClient = new QueryClient();
  const { current } = mountDashboard({ pending: pending.promise }, queryClient);
  await change();

  await act(async () => {
    pending.resolve(PAGE_DATA);
    await pending.promise;
  });

  expect(current().hasPageData).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

test.each(TOKEN_CHANGES)("data already shown is dropped when %s", async (_change, change) => {
  const { current, queryClient } = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });
  expect(current().hasPageData).toBe(true);
  await change();

  expect(current().hasPageData).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});

test.each(["before", "after"])(
  "when Convex refuses the page's token and the browser's session is unknown, data that arrives %s that is not used under the new token",
  async (arrives) => {
    sessionServer = new Promise(() => {});
    browserSession = "ben";
    convexRefusesPageToken = true;
    const pending = Promise.withResolvers<PageOverviewData>();
    const queryClient = new QueryClient();
    const { current } = mountDashboard({ pending: pending.promise }, queryClient);

    if (arrives === "before") pending.resolve(PAGE_DATA);

    await until(() => tokenRequests === 1);

    await act(async () => {
      pending.resolve(PAGE_DATA);
      await pending.promise;
    });

    expect(current().hasPageData).toBe(false);
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  },
);

test("another tab signing out sends the dashboard to the login page, and leaving it removes the data", async () => {
  const dashboard = await openDashboard({ pending: Promise.resolve(PAGE_DATA) });
  await changeSessionInAnotherTab(null, () => !dashboard.current().isLoading);

  expect(dashboard.current().isAuthenticated).toBe(false);
  dashboard.unmount();
  expect(dashboard.queryClient.getQueryCache().getAll()).toEqual([]);
});

test("a switch leaves the live results that replaced or preceded the page's data", async () => {
  const queryClient = new QueryClient();
  const live = { events: [], hasEvents: false };
  queryClient.setQueryData(workingSetKey, live);
  await openDashboard({ pending: Promise.resolve(PAGE_DATA) }, queryClient);
  queryClient.setQueryData(orgKey, { ...ORG });

  await changeSessionInAnotherTab("ben", () => tokenRequests === 1);

  expect(queryClient.getQueryData(workingSetKey)).toEqual(live);
  expect(queryClient.getQueryData(orgKey)).toEqual(ORG);
  expect(queryClient.getQueryData(accessKey)).toBeUndefined();
});

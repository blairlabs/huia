// @vitest-environment happy-dom
import { convexQuery, ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { Redacted } from "effect";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { orgPageQuery } from "@/features/organization/queries";
import { fakeConvexServer } from "@/lib/convex-server-test-helper";
import { currentUserQuery } from "@/lib/convex-queries";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { asId } from "@/shared/ids";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const previousPageQuery = convexQuery(api.events.queries.getPublic, { eventSlug: "earlier" });

/** Better Auth's session, or `null` for a browser that is signed out. */
let browserSession: { id: string; expiresAt: string } | null;
let tokenRequests: number;
let sessionReads: number;

/** Holds back Better Auth's session and token answers until they resolve. */
let sessionServer: Promise<void>;
let tokenServer: Promise<void>;
let tokenLifetimeSeconds: number;

const session = (id: string, expiresAt = "2030-01-01T00:00:00.000Z") => ({ id, expiresAt });

/** A Convex token for a Better Auth session, different each time. */
function convexToken(sessionId: string) {
  tokenRequests += 1;
  const iat = 1_800_000_000 + tokenRequests;
  const payload = { sessionId, iat, exp: iat + tokenLifetimeSeconds };

  return `header.${btoa(JSON.stringify(payload))}.signature`;
}

let organisationName: string;

function answer({ udfPath }: { udfPath: string }, sessionId: string | null) {
  switch (udfPath) {
    case "organizations:getPublicPage":
      return { org: { name: organisationName } };
    case "auditLog:listTargets":
      return { page: [{ _id: `records for ${sessionId}` }], isDone: true, continueCursor: "" };
    default:
      return { email: `${sessionId}@example.com` };
  }
}

beforeEach(() => {
  browserSession = session("ana-1");
  tokenRequests = 0;
  sessionReads = 0;
  sessionServer = Promise.resolve();
  tokenServer = Promise.resolve();
  tokenLifetimeSeconds = 900;
  organisationName = "Wrenfield";

  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);

    if (url.includes("/convex/token")) {
      await tokenServer;

      return Response.json({ token: browserSession && convexToken(browserSession.id) });
    }

    if (url.includes("/sign-out")) {
      browserSession = null;

      return Response.json({ success: true });
    }

    if (url.includes("/sign-in")) {
      browserSession = session("ana-2");

      return Response.json({ token: "token", user: { id: "user" } });
    }

    await sessionServer;
    sessionReads += 1;

    return Response.json(browserSession && { session: browserSession, user: { id: "user" } });
  });

  vi.resetModules();
});

/** Asks for a signed-in person's data the way the dashboard does: only while Convex is signed in. */
function PrivateScreen() {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return <p>Loading</p>;

  return isAuthenticated ? <PrivateData /> : <p>Signed out</p>;
}

function PrivateData() {
  const { data: user } = useQuery(currentUserQuery());

  const { results } = usePaginatedQuery(
    api.auditLog.listTargets,
    { entryId: asId<"auditLog">("entry") },
    { initialNumItems: 1 },
  );

  return (
    <p>
      {user?.email ?? "No person yet"}, {results[0]?._id ?? "no records yet"}
    </p>
  );
}

function PublicLine() {
  const { data } = useQuery(orgPageQuery);

  return <h1>{data?.org.name ?? "No organisation yet"}</h1>;
}

/** Opens a page with the app's own auth provider, Better Auth client and Convex client, and records each text it shows. */
async function openPage(pageConvexToken: PageConvexToken = {}) {
  const { AppAuthProvider } = await import("@/lib/auth");
  const { authClient } = await import("@/lib/auth-client");
  const { convex } = await import("@/lib/convex");
  const { server, WebSocket } = fakeConvexServer(answer);
  vi.stubGlobal("WebSocket", WebSocket);

  const convexQueryClient = new ConvexQueryClient(convex);

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: convexQueryClient.queryFn(),
        retry: false,
      },
    },
  });

  convexQueryClient.connect(queryClient);

  const router = createRouter({
    history: createMemoryHistory(),
    context: { queryClient, pageConvexToken },
    routeTree: createRootRouteWithContext<{
      queryClient: QueryClient;
      pageConvexToken: PageConvexToken;
    }>()({
      component: () => (
        <AppAuthProvider>
          <PublicLine />
          <PrivateScreen />
        </AppAuthProvider>
      ),
    }),
  });

  const container = document.createElement("div");
  const texts: string[] = [];

  const observer = new MutationObserver(() => {
    const text = container.textContent;

    if (text && text !== texts.at(-1)) texts.push(text);
  });

  observer.observe(container, { childList: true, characterData: true, subtree: true });
  const root = createRoot(container);

  root.render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  onTestFinished(async () => {
    root.unmount();
    observer.disconnect();
    await convex.close();
    vi.unstubAllGlobals();
  });

  const shows = (text: string) =>
    vi.waitUntil(() => container.textContent === text, { interval: 1, timeout: 3000 });

  const currentText = () => container.textContent;

  return { authClient, convex, currentText, queryClient, server, shows, texts };
}

const signedInText = (sessionId: string) =>
  `Wrenfield${sessionId}@example.com, records for ${sessionId}`;

/** Every value the query cache holds, as text. */
const cachedText = (queryClient: QueryClient) =>
  JSON.stringify(
    queryClient
      .getQueryCache()
      .getAll()
      .map(({ state }) => state.data),
  );

/** Tells the page that another tab changed the session, or only read it, as Better Auth does. */
function announceSessionChange() {
  window.dispatchEvent(
    Object.assign(new Event("storage"), {
      key: "better-auth.message",
      newValue: JSON.stringify({ event: "session", data: { trigger: "getSession" } }),
    }),
  );
}

/** Waits until the page is past its loading state, whatever it shows. */
const loaded = (page: { currentText: () => string }) =>
  vi.waitUntil(() => !page.currentText().includes("Loading"), { interval: 1, timeout: 3000 });

test("switching account while the live connection is down never shows the first person's data to the second", async () => {
  const page = await openPage();
  await page.shows(signedInText("ana-1"));

  page.server.drop();
  browserSession = session("ben-1");
  announceSessionChange();
  await page.shows("WrenfieldLoading");

  page.server.isHoldingResults = true;
  page.server.restore();
  await loaded(page);
  expect(page.currentText()).toBe("WrenfieldNo person yet, no records yet");

  page.server.sendResults();
  await page.shows(signedInText("ben-1"));
});

/** Waits until Better Auth has answered another session request. */
async function sessionRead() {
  const reads = sessionReads;
  await vi.waitUntil(() => sessionReads > reads, { interval: 1 });
}

type Page = Awaited<ReturnType<typeof openPage>>;

function changeInAnotherTab(id: string | null) {
  browserSession = id === null ? null : session(id);
  announceSessionChange();
}

const SESSION_CHANGES: [string, string, (page: Page) => Promise<void>][] = [
  [
    "another tab switches account",
    signedInText("ben-1"),
    () => {
      changeInAnotherTab("ben-1");

      return Promise.resolve();
    },
  ],
  [
    "another tab signs out",
    "WrenfieldSigned out",
    () => {
      changeInAnotherTab(null);

      return Promise.resolve();
    },
  ],
  [
    "another tab signs the same person in again",
    signedInText("ana-2"),
    () => {
      changeInAnotherTab("ana-2");

      return Promise.resolve();
    },
  ],
  [
    "another tab switches away and back",
    signedInText("ana-2"),
    async (page) => {
      changeInAnotherTab("ben-1");
      await page.shows(signedInText("ben-1"));
      changeInAnotherTab("ana-2");
    },
  ],
  [
    "this tab signs out",
    "WrenfieldSigned out",
    async (page) => {
      await page.authClient.signOut();
    },
  ],
  [
    "this tab signs out and the same person signs in again",
    signedInText("ana-2"),
    async (page) => {
      await page.authClient.signOut();
      await page.shows("WrenfieldSigned out");
      await page.authClient.signIn.email({ email: "ana@example.com", password: "password" });
    },
  ],
];

test.each(SESSION_CHANGES)(
  "when %s, nothing from the first session is left",
  async (_change, endsWith, changeSession) => {
    const page = await openPage();
    await page.shows(signedInText("ana-1"));
    await page.queryClient.query(previousPageQuery);
    expect(cachedText(page.queryClient)).toContain("ana-1");
    const changedAt = page.texts.length;

    await changeSession(page);
    await page.shows(endsWith);

    expect(page.texts.slice(changedAt).join("\n")).not.toContain("ana-1");
    expect(cachedText(page.queryClient)).not.toContain("ana-1");
    expect(page.queryClient.getQueryState(previousPageQuery.queryKey)).toBeUndefined();
  },
);

test("a reply sent for the first session that arrives after a switch is not kept", async () => {
  const page = await openPage();
  await page.shows(signedInText("ana-1"));
  const token = Promise.withResolvers<void>();
  tokenServer = token.promise;

  changeInAnotherTab("ben-1");
  await page.shows("WrenfieldLoading");
  page.server.sendLateResults("ana-1");
  token.resolve();
  await page.shows(signedInText("ben-1"));

  expect(cachedText(page.queryClient)).not.toContain("ana-1");
  expect(page.texts.slice(page.texts.indexOf("WrenfieldLoading") + 1).join()).toContain("ben-1");
});

test("a public part of the page stays up and live through a switch", async () => {
  const page = await openPage();
  await page.shows(signedInText("ana-1"));
  const changedAt = page.texts.length;

  changeInAnotherTab("ben-1");
  await page.shows(signedInText("ben-1"));
  expect(page.texts.slice(changedAt).every((text) => text.startsWith("Wrenfield"))).toBe(true);

  organisationName = "Renamed";
  page.server.sendResults();
  await vi.waitUntil(() => page.currentText().startsWith("Renamed"), { interval: 1 });
});

const SAME_SESSION: [string, (page: Page) => Promise<void> | void][] = [
  [
    "the browser reads the same session again",
    async () => {
      announceSessionChange();
      await sessionRead();
    },
  ],
  [
    "the window gets focus again",
    async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await sessionRead();
    },
  ],
  [
    "the session's expiry is extended",
    async () => {
      browserSession = session("ana-1", "2031-01-01T00:00:00.000Z");
      announceSessionChange();
      await sessionRead();
    },
  ],
  [
    "the live connection drops and comes back",
    async ({ server }) => {
      server.drop();
      server.restore();
      await vi.waitUntil(() => server.signedIn.length === 2, { interval: 1 });
    },
  ],
  [
    "Convex refuses an expired token and gets a new one",
    async ({ server }) => {
      server.rejectToken();
      await vi.waitUntil(() => server.signedIn.length === 2, { interval: 1, timeout: 3000 });
    },
  ],
];

/** What the page showed, and the cached queries it lost or added, while `run` did something that keeps the session. */
async function changesDuring(page: Page, run: () => Promise<void> | void) {
  const queryCache = page.queryClient.getQueryCache();
  await page.shows(signedInText("ana-1"));
  await page.queryClient.query(previousPageQuery);
  const queries = queryCache.getAll();
  const shown = page.texts.length;

  await run();

  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });

  const after = queryCache.getAll();

  return {
    texts: page.texts.slice(shown),
    removed: queries.filter((query) => !after.includes(query)),
    added: after.filter((query) => !queries.includes(query)),
  };
}

const NO_CHANGES = { texts: [], removed: [], added: [] };

test.each(SAME_SESSION)("when %s, nothing is cleared", async (_event, run) => {
  const page = await openPage();

  await expect(changesDuring(page, () => run(page))).resolves.toEqual(NO_CHANGES);
});

test("when the Convex token is renewed before it expires, nothing is cleared", async () => {
  tokenLifetimeSeconds = 10.2;
  const page = await openPage();

  const changes = await changesDuring(page, async () => {
    await vi.waitUntil(() => page.server.signedIn.length >= 3, { interval: 1, timeout: 3000 });
  });

  expect(changes).toEqual(NO_CHANGES);
  expect(new Set(page.server.signedIn)).toEqual(new Set(["ana-1"]));
});

test("a first load with the page's own token shows its data once, and keeps it when the session loads", async () => {
  const answered = Promise.withResolvers<void>();
  sessionServer = answered.promise;
  const page = await openPage({ value: Redacted.make(convexToken("ana-1")) });

  const changes = await changesDuring(page, async () => {
    answered.resolve();
    await sessionRead();
  });

  expect(changes).toEqual(NO_CHANGES);
  expect(page.texts.filter((text) => text.includes("Loading"))).toHaveLength(1);
});

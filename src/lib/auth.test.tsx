// @vitest-environment happy-dom
import { convexQuery, ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  createBrowserHistory,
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
import { endSessionStore } from "@/lib/end-session-store-test-helper";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { asId } from "@/shared/ids";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const previousPageQuery = convexQuery(api.events.queries.getPublic, { eventSlug: "earlier" });

/** Better Auth's session, or `null` for a browser that is signed out. */
let browserSession: { id: string; expiresAt: string } | null;

/** The session the sign-in form starts. */
let nextSession: { id: string; expiresAt: string };
let tokenRequests: number;
let sessionReads: number;

/** Holds back Better Auth's session answers until it resolves. */
let sessionServer: Promise<void>;
let tokenLifetimeSeconds: number;

/** Holds back the tokens of the sessions it names, each until its promise resolves. */
let heldTokens: Map<string, Promise<void>>;

type Failing = (signal: AbortSignal) => Promise<Response>;

/** What a token request comes to instead of its answer, while set, and the signal of each such request. */
let failingTokens: Failing | undefined;
let failedTokens: AbortSignal[];

const session = (id: string, expiresAt = "2030-01-01T00:00:00.000Z") => ({ id, expiresAt });

/** The user a session such as `ana-1` belongs to. */
const userId = (sessionId: string) => sessionId.replace(/-.*/, "");

/** A Convex token for a Better Auth session, different each time. */
function convexToken(sessionId: string) {
  tokenRequests += 1;
  const iat = 1_800_000_000 + tokenRequests;
  const payload = { sub: userId(sessionId), sessionId, iat, exp: iat + tokenLifetimeSeconds };

  return `header.${btoa(JSON.stringify(payload))}.signature`;
}

function answer({ udfPath }: { udfPath: string }, sessionId: string | null) {
  switch (udfPath) {
    case "organizations:getPublicPage":
      return { org: { name: "Wrenfield" } };
    case "auditLog:listTargets":
      return { page: [{ _id: `records for ${sessionId}` }], isDone: true, continueCursor: "" };
    default:
      return { email: `${sessionId}@example.com` };
  }
}

beforeEach(() => {
  browserSession = session("ana-1");
  nextSession = session("ana-2");
  tokenRequests = 0;
  sessionReads = 0;
  sessionServer = Promise.resolve();
  tokenLifetimeSeconds = 900;
  heldTokens = new Map();
  failingTokens = undefined;
  failedTokens = [];

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);

    if (url.includes("/convex/token")) {
      if (failingTokens) {
        const signal = init?.signal ?? new AbortController().signal;
        failedTokens.push(signal);

        return await failingTokens(signal);
      }

      const token = browserSession && convexToken(browserSession.id);

      await heldTokens.get(browserSession?.id ?? "");

      return Response.json({ token });
    }

    if (url.includes("/sign-out")) {
      browserSession = null;

      return Response.json({ success: true });
    }

    if (url.includes("/sign-in")) {
      browserSession = nextSession;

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
async function openPage(pageConvexToken: PageConvexToken = {}, path = "/") {
  window.history.replaceState(null, "", path);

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
    history: createBrowserHistory(),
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
  let shownAtReload: string | undefined;

  const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {
    shownAtReload = container.textContent;
  });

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
    await endSessionStore();
    observer.disconnect();
    await convex.close();
    reload.mockRestore();
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  });

  const shows = (text: string) =>
    vi.waitUntil(() => container.textContent === text, { interval: 1, timeout: 3000 });

  return {
    authClient,
    convex,
    queryClient,
    reload,
    router,
    server,
    shownAtReload: () => shownAtReload,
    shows,
    texts,
  };
}

const signedInText = (sessionId: string) =>
  `Wrenfield${sessionId}@example.com, records for ${sessionId}`;

/** Tells the page that another tab changed the session, or only read it, as Better Auth does. */
function announceSessionChange() {
  window.dispatchEvent(
    Object.assign(new Event("storage"), {
      key: "better-auth.message",
      newValue: JSON.stringify({ event: "session", data: { trigger: "getSession" } }),
    }),
  );
}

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

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Long enough for the page to act on anything it was told. */
const settled = () => wait(50);

/** Each way the browser's account changes, and how long the page's Convex token lasts, if that matters. Convex renews a token 10 seconds before it expires. */
const PERSON_CHANGES: [string, (page: Page) => Promise<void> | void, number?][] = [
  ["another tab switches account", () => changeInAnotherTab("ben-1")],
  [
    "another tab switches account while the live connection is down",
    async ({ server, shows }) => {
      server.drop();
      changeInAnotherTab("ben-1");
      await shows("WrenfieldSigned out");
      server.restore();
    },
  ],
  [
    "another tab signs out and somebody else signs in here",
    async ({ authClient, shows }) => {
      changeInAnotherTab(null);
      await shows("WrenfieldSigned out");
      nextSession = session("ben-1");
      await authClient.signIn.email({ email: "ben@example.com", password: "password" });
    },
  ],
  [
    "Convex refuses the token after an account switch the page never heard of",
    ({ server }) => {
      browserSession = session("ben-1");
      server.rejectToken();
    },
  ],
  [
    "a scheduled token renewal brings somebody else's token",
    () => {
      browserSession = session("ben-1");
    },
    10.2,
  ],
];

const RELOADED_FOR_BEN = {
  reloads: 1,
  shownAtReload: "WrenfieldSigned out",
  signedInAsBen: false,
  showedBen: false,
};

/** What the page did by the time it reloaded, once it had time to do more. */
async function afterReload(page: Page) {
  await vi.waitUntil(() => page.reload.mock.calls.length > 0, { interval: 1, timeout: 3000 });
  await settled();

  return {
    reloads: page.reload.mock.calls.length,
    shownAtReload: page.shownAtReload(),
    signedInAsBen: page.server.signedIn.includes("ben-1"),
    showedBen: page.texts.join().includes("ben"),
  };
}

test.each(PERSON_CHANGES)(
  "when %s, the page reloads as theirs",
  async (_change, changePerson, tokenLifetime = 900) => {
    tokenLifetimeSeconds = tokenLifetime;
    const page = await openPage();
    await page.shows(signedInText("ana-1"));

    await changePerson(page);

    await expect(afterReload(page)).resolves.toEqual(RELOADED_FOR_BEN);
  },
);

test("when the account changed since the server made the page's own token, the page reloads", async () => {
  const answered = Promise.withResolvers<void>();
  sessionServer = answered.promise;
  const page = await openPage({ value: Redacted.make(convexToken("ana-1")) });
  await page.shows(signedInText("ana-1"));

  browserSession = session("ben-1");
  answered.resolve();

  await expect(afterReload(page)).resolves.toEqual(RELOADED_FOR_BEN);
});

test.each(PERSON_CHANGES)(
  "when %s and the page fails to reload, it goes on signed out",
  async (_change, changePerson, tokenLifetime = 900) => {
    tokenLifetimeSeconds = tokenLifetime;
    const page = await openPage();
    await page.shows(signedInText("ana-1"));
    await changePerson(page);
    await page.shows("WrenfieldSigned out");
    const before = page.server.mutations.length;

    page.server.drop();
    page.server.restore();
    await vi.waitUntil(() => page.server.mutations.length > before, { interval: 1, timeout: 3000 });

    expect(page.server.mutations.slice(before)).toEqual([
      { udfPath: "users:ensureCurrent", session: null },
    ]);

    await expect(page.queryClient.query(previousPageQuery)).resolves.toEqual({
      email: "null@example.com",
    });
  },
);

test.each([
  ["before", ["ben-1", "ana-1"]],
  ["after", ["ana-1", "ben-1"]],
])(
  "a token the page no longer wants, arriving just %s the one it does, is not taken for a change of person",
  async (_order, arrivals) => {
    const released = new Map(arrivals.map((id) => [id, Promise.withResolvers<void>()]));
    heldTokens = new Map([...released].map(([id, { promise }]) => [id, promise]));
    browserSession = null;
    const page = await openPage();
    await page.shows("WrenfieldSigned out");

    changeInAnotherTab("ben-1");
    await vi.waitUntil(() => tokenRequests === 1, { interval: 1 });
    changeInAnotherTab("ana-1");
    await vi.waitUntil(() => tokenRequests === 2, { interval: 1 });

    for (const id of arrivals) {
      released.get(id)?.resolve();
      await settled();
    }

    await page.shows(signedInText("ana-1"));
    expect(page.reload).not.toHaveBeenCalled();
  },
);

const SAME_PERSON: [string, string, (page: Page) => Promise<void> | void][] = [
  [
    "another tab signs the same person in again",
    signedInText("ana-2"),
    () => changeInAnotherTab("ana-2"),
  ],
  [
    "the same person signs out and in again here",
    signedInText("ana-2"),
    async ({ authClient, shows }) => {
      await authClient.signOut();
      await shows("WrenfieldSigned out");
      await authClient.signIn.email({ email: "ana@example.com", password: "password" });
    },
  ],
  ["another tab signs out", "WrenfieldSigned out", () => changeInAnotherTab(null)],
  [
    "Convex refuses an expired token and gets a new one",
    signedInText("ana-1"),
    async ({ server }) => {
      server.rejectToken();
      await vi.waitUntil(() => server.signedIn.length === 2, { interval: 1, timeout: 3000 });
    },
  ],
  [
    "the browser reads the same session again",
    signedInText("ana-1"),
    async () => {
      announceSessionChange();
      await sessionRead();
    },
  ],
];

test.each(SAME_PERSON)(
  "when %s, the page is not reloaded and keeps its results",
  async (_event, endsWith, run) => {
    const page = await openPage();
    await page.shows(signedInText("ana-1"));
    await page.queryClient.query(previousPageQuery);
    const kept = page.queryClient.getQueryCache().find({ queryKey: previousPageQuery.queryKey });

    await run(page);
    await page.shows(endsWith);
    await settled();

    expect(page.reload).not.toHaveBeenCalled();
    expect(page.queryClient.getQueryCache().getAll()).toContain(kept);
  },
);

test("a page opened signed out is not reloaded by the first person to sign in", async () => {
  browserSession = null;
  const page = await openPage();
  await page.shows("WrenfieldSigned out");

  changeInAnotherTab("ben-1");
  await page.shows(signedInText("ben-1"));

  expect(page.reload).not.toHaveBeenCalled();
});

const openDashboard = () => openPage({}, "/dashboard/check-in");

/** Long enough for a scheduled renewal, which Convex starts 10 seconds before the token expires. */
const RENEWED_AT_ONCE = 10.2;

const failedTries = (count: number) =>
  vi.waitUntil(() => failedTokens.length >= count, { interval: 1, timeout: 3000 });

const networkFailure: Failing = () => Promise.reject(new TypeError("Failed to fetch"));

const answers =
  (status: number, body: { token: null } | null = null): Failing =>
  () =>
    Promise.resolve(Response.json(body, { status }));

/** Never answers, like a request on a network that went dead. */
const hangs: Failing = (signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });

test.each([
  ["the network fails", networkFailure],
  ["the server fails", answers(503)],
  ["the server is too busy", answers(429)],
])(
  "when %s during a token renewal, a dashboard page stays signed in and gets its token later",
  async (_failure, failing) => {
    tokenLifetimeSeconds = RENEWED_AT_ONCE;
    const page = await openDashboard();
    await page.shows(signedInText("ana-1"));

    failingTokens = failing;
    await failedTries(1);
    await settled();
    tokenLifetimeSeconds = 900;
    failingTokens = undefined;
    await vi.waitUntil(() => page.server.signedIn.length === 2, { interval: 1, timeout: 3000 });
    await settled();

    expect(page.texts.join()).not.toContain("Signed out");
    await page.shows(signedInText("ana-1"));
  },
);

test.each([
  ["that the session has ended", answers(401)],
  ["with no token", answers(200, { token: null })],
])(
  "when the server answers a token renewal %s, a dashboard page signs out at once",
  async (_answer, answering) => {
    tokenLifetimeSeconds = RENEWED_AT_ONCE;
    const page = await openDashboard();
    await page.shows(signedInText("ana-1"));

    failingTokens = answering;
    await page.shows("WrenfieldSigned out");

    expect(failedTokens).toHaveLength(1);
  },
);

test("a public page does not wait for a token request that fails", async () => {
  const page = await openPage();
  await page.shows(signedInText("ana-1"));

  failingTokens = answers(503);
  page.server.rejectToken();
  await page.shows("WrenfieldSigned out");

  expect(failedTokens).toHaveLength(1);
  await expect(page.queryClient.query(previousPageQuery)).resolves.toBeDefined();
});

test("a public page reached from the dashboard gets its data when the next try fails", async () => {
  const page = await openDashboard();
  await page.shows(signedInText("ana-1"));

  failingTokens = answers(503);
  page.server.rejectToken();
  await failedTries(1);
  void page.router.navigate({ to: "/" });
  await page.shows("WrenfieldSigned out");

  expect(failedTokens).toHaveLength(2);
  await expect(page.queryClient.query(previousPageQuery)).resolves.toBeDefined();
});

/** An answer whose status has arrived and whose body follows when `body` resolves. */
const bodyLater = (body: Promise<string>) =>
  new Response(
    new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode(await body));
        controller.close();
      },
    }),
    { headers: { "content-type": "application/json" } },
  );

const LATE_ANSWERS: [string, (body: Promise<string>) => Promise<Response>][] = [
  ["answer", async (body) => new Response(await body)],
  ["answer's body", (body) => Promise.resolve(bodyLater(body))],
];

/** Opens a dashboard page and has `ask` start a token request, which waits for the part of its answer that `arrive` delivers. */
async function openWithLateToken(
  late: (body: Promise<string>) => Promise<Response>,
  ask?: (page: Page) => void,
) {
  if (!ask) tokenLifetimeSeconds = RENEWED_AT_ONCE;

  const page = await openDashboard();
  await page.shows(signedInText("ana-1"));
  const body = Promise.withResolvers<string>();

  failingTokens = () => late(body.promise);
  ask?.(page);
  await failedTries(1);
  await settled();
  failingTokens = undefined;
  tokenLifetimeSeconds = 900;

  return { page, arrive: () => body.resolve(JSON.stringify({ token: convexToken("ana-1") })) };
}

test.each(LATE_ANSWERS)(
  "a token %s that arrives after signing out is ignored",
  async (_part, late) => {
    const { page, arrive } = await openWithLateToken(late, ({ server }) => server.rejectToken());

    changeInAnotherTab(null);
    await page.shows("WrenfieldSigned out");
    arrive();
    await settled();

    expect(page.server.signedIn.filter(Boolean)).toEqual(["ana-1"]);
    await page.shows("WrenfieldSigned out");
  },
);

test.each(LATE_ANSWERS)(
  "a token %s that arrives after signing out and in again does not disturb the new session",
  async (_part, late) => {
    const { page, arrive } = await openWithLateToken(late);

    changeInAnotherTab(null);
    await page.shows("WrenfieldSigned out");
    changeInAnotherTab("ana-2");
    arrive();
    await page.shows(signedInText("ana-2"));
    await settled();

    expect(page.server.signedIn.filter(Boolean)).toEqual(["ana-1", "ana-2"]);
    await page.shows(signedInText("ana-2"));
  },
);

test("signing out while token requests fail stops them, so public data still loads", async () => {
  const page = await openDashboard();
  await page.shows(signedInText("ana-1"));

  failingTokens = networkFailure;
  page.server.rejectToken();
  await failedTries(1);
  changeInAnotherTab(null);
  await page.shows("WrenfieldSigned out");

  await expect(page.queryClient.query(previousPageQuery)).resolves.toEqual({
    email: "null@example.com",
  });

  expect(failedTokens).toHaveLength(1);
});

test("when the account changes while token requests fail, the page reloads as theirs", async () => {
  const page = await openDashboard();
  await page.shows(signedInText("ana-1"));

  failingTokens = networkFailure;
  page.server.rejectToken();
  await failedTries(1);
  changeInAnotherTab("ben-1");
  await failedTries(2);
  failingTokens = undefined;

  await expect(afterReload(page)).resolves.toEqual({
    ...RELOADED_FOR_BEN,
    shownAtReload: "WrenfieldSigned out",
  });
});

test("a newer token request ends an older one that hangs", async () => {
  tokenLifetimeSeconds = RENEWED_AT_ONCE;
  const page = await openDashboard();
  await page.shows(signedInText("ana-1"));

  failingTokens = hangs;
  await failedTries(1);
  page.server.rejectToken();
  await failedTries(2);
  await settled();

  expect(failedTokens.map(({ aborted }) => aborted)).toEqual([true, false]);
  expect(page.texts.join()).not.toContain("Signed out");
});

test("a dashboard page keeps trying while the browser says it is offline, which can be wrong", async () => {
  const page = await openDashboard();
  await page.shows(signedInText("ana-1"));
  onTestFinished(() => void window.dispatchEvent(new Event("online")));

  window.dispatchEvent(new Event("offline"));
  failingTokens = networkFailure;
  page.server.rejectToken();
  await failedTries(1);
  failingTokens = undefined;
  await vi.waitUntil(() => page.server.signedIn.length === 2, { interval: 1, timeout: 3000 });

  expect(page.texts.join()).not.toContain("Signed out");
});

test("a change made while token requests fail is sent once the same person has a token", async () => {
  const page = await openDashboard();
  await page.shows(signedInText("ana-1"));
  const before = page.server.mutations.length;

  failingTokens = networkFailure;
  page.server.rejectToken();
  await failedTries(1);
  void page.convex.mutation(api.users.ensureCurrent, {});
  await settled();
  expect(page.server.mutations).toHaveLength(before);
  failingTokens = undefined;
  await vi.waitUntil(() => page.server.mutations.length > before, { interval: 1, timeout: 3000 });

  expect(page.server.mutations.slice(before)).toContainEqual({
    udfPath: "users:ensureCurrent",
    session: "ana-1",
  });
});

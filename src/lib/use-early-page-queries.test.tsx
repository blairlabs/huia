// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { Redacted, Result } from "effect";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { PageConvexToken } from "@/lib/page-convex-token";
import type { OpeningQuery, RouterContext } from "@/lib/router-context";
import { asId } from "@/shared/ids";
import { itemAt } from "@/shared/item-at-test-helper";
import { parseJson } from "@/shared/json";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const clientMessage = z.object({
  type: z.string(),
  value: z.string().optional(),
  newVersion: z.number().optional(),
  modifications: z
    .array(
      z.object({
        type: z.enum(["Add", "Remove"]),
        queryId: z.number(),
        udfPath: z.string().optional(),
      }),
    )
    .default([]),
});

const claims = z.object({ sessionId: z.string() });

const PARTICIPANTS = "/dashboard/events/event/participants";

/** What Participants lists when it opens without a filter: the organisation, which the dashboard asks for too, and two queries of its own. */
const OPENING_QUERIES: OpeningQuery[] = [
  { name: "organizations:get", args: {} },
  { name: "events/queries:getById", args: { eventId: "event" } },
  { name: "registrations:listPage", args: { eventId: "event" } },
];

const EARLY_QUERIES = [
  "users:current",
  "memberships:current",
  "organizations:get",
  "events/queries:getById",
  "registrations:listPage",
];

const ASKED = EARLY_QUERIES.map((name) => `ask ${name}`);

const ENDED = EARLY_QUERIES.map((name) => `end ${name}`);

const TIMESTAMPS = { start: "AAAAAAAAAAA=", signedIn: "AQAAAAAAAAA=", updated: "AgAAAAAAAAA=" };

/** The Better Auth session the browser's cookie holds, which another tab can change. */
let browserSession: string | null;

/** Holds back Better Auth's session answers until it resolves. */
let sessionServer: Promise<void>;
let tokensMade: number;

/** A Convex token for a Better Auth session, different each time. */
function convexToken(sessionId: string) {
  tokensMade += 1;
  const iat = 1_800_000_000 + tokensMade;

  return `header.${btoa(JSON.stringify({ sessionId, iat, exp: iat + 900 }))}.signature`;
}

const sessionOf = (token: string) =>
  claims.parse(Result.getOrThrow(parseJson(atob(token.split(".")[1] ?? "")))).sessionId;

beforeEach(() => {
  browserSession = "ana-1";
  sessionServer = Promise.resolve();
  tokensMade = 0;
  vi.resetModules();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);

    if (url.endsWith("/convex/token")) {
      return Response.json({ token: browserSession && convexToken(browserSession) });
    }

    await sessionServer;

    return Response.json(
      browserSession && {
        session: { id: browserSession, expiresAt: "2030-01-01T00:00:00.000Z" },
        user: { id: "user" },
      },
    );
  });
});

type QueryUpdate = {
  type: "QueryUpdated";
  queryId: number;
  value: string;
  logLines: string[];
  journal: null;
};

type ServerVersion = { querySet: number; identity: number; ts: string };

type ServerMessage =
  | { type: "AuthError"; error: string; baseVersion: number; authUpdateAttempted: boolean }
  | {
      type: "Transition";
      startVersion: ServerVersion;
      endVersion: ServerVersion;
      modifications: QueryUpdate[];
    };

type OpenPageOptions = {
  openingQueries?: OpeningQuery[] | undefined;
  token?: string | undefined;
  /** How many of the page's first tokens Convex refuses. */
  refusals?: number;
  strict?: boolean;
};

/**
 * Opens a dashboard page the server rendered for `ana-1`, with the app's own auth provider, Better
 * Auth client and Convex client, and records in order what it tells a stand-in for Convex's server.
 */
async function openPage({
  openingQueries = OPENING_QUERIES,
  token = convexToken("ana-1"),
  refusals = 0,
  strict = false,
}: OpenPageOptions = {}) {
  const sent: string[] = [];
  const queries = new Map<number, string>();
  let refusalsLeft = refusals;
  let attempts = 0;
  let reachable = Promise.resolve();
  const connections: ServerSocket[] = [];

  class ServerSocket {
    static readonly OPEN = 1;
    readyState = 0;
    onopen: (() => void) | undefined;
    onclose: ((event: { code: number; reason: string }) => void) | undefined;
    onmessage: ((event: { data: string }) => void) | undefined;
    version = { querySet: 0, identity: 0, ts: TIMESTAMPS.start };
    querySet = 0;

    constructor() {
      attempts += 1;
      connections.push(this);
      void this.open(reachable);
    }

    async open(network: Promise<void>) {
      await network;

      if (this.readyState !== 0) return;

      this.readyState = 1;
      sent.push("connect");
      this.onopen?.();
    }

    send(text: string) {
      const message = clientMessage.parse(Result.getOrThrow(parseJson(text)));

      if (message.type === "Authenticate") this.signIn(message.value);

      if (message.newVersion !== undefined) this.querySet = message.newVersion;

      for (const { type, queryId, udfPath } of message.modifications) {
        if (udfPath) queries.set(queryId, udfPath);
        sent.push(`${type === "Add" ? "ask" : "end"} ${queries.get(queryId)}`);

        if (type === "Remove") queries.delete(queryId);
      }
    }

    signIn(value: string | undefined) {
      sent.push(value ? `sign in ${sessionOf(value)}` : "sign out");

      if (value && refusalsLeft > 0) {
        refusalsLeft -= 1;
        this.answer({
          type: "AuthError",
          error: "Expired",
          baseVersion: this.version.identity,
          authUpdateAttempted: true,
        });

        return;
      }

      this.transition({ identity: this.version.identity + 1, ts: TIMESTAMPS.signedIn }, []);
    }

    transition(change: Partial<ServerVersion>, modifications: QueryUpdate[]) {
      const startVersion = this.version;
      const endVersion = { ...startVersion, ...change };
      this.version = endVersion;
      this.answer({ type: "Transition", startVersion, endVersion, modifications });
    }

    answer(message: ServerMessage) {
      setTimeout(() => {
        if (this.readyState === 1) {
          act(() => this.onmessage?.({ data: JSON.stringify(message) }));
        }
      }, 0);
    }

    close() {
      this.readyState = 3;
      setTimeout(() => this.onclose?.({ code: 1000, reason: "" }), 0);
    }
  }

  vi.stubGlobal("WebSocket", ServerSocket);

  const { AppAuthProvider } = await import("@/lib/auth");
  const { convex } = await import("@/lib/convex");
  const { useEarlyPageQueries } = await import("@/lib/use-early-page-queries");

  type PageContext = Pick<RouterContext, "dashboardLoads" | "pageConvexToken">;

  const pageConvexToken: PageConvexToken = token ? { value: Redacted.make(token) } : {};
  const context: PageContext = { pageConvexToken, dashboardLoads: { openingQueries } };

  function Dashboard() {
    useEarlyPageQueries(context);

    return null;
  }

  const root = createRootRouteWithContext<PageContext>()({
    component: () => (
      <AppAuthProvider>
        <Outlet />
      </AppAuthProvider>
    ),
  });

  const publicPage = createRoute({ getParentRoute: () => root, path: "/" });

  const dashboard = createRoute({
    getParentRoute: () => root,
    path: "/dashboard/$",
    component: Dashboard,
  });

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: [PARTICIPANTS] }),
    context,
    routeTree: root.addChildren([publicPage, dashboard]),
  });

  await router.load();

  const page = createRoot(document.createElement("div"));
  const app = <RouterProvider router={router} />;
  act(() => page.render(strict ? <StrictMode>{app}</StrictMode> : app));

  onTestFinished(async () => {
    vi.useRealTimers();
    act(() => page.unmount());
    await convex.close();
    vi.unstubAllGlobals();
  });

  const connection = () => itemAt(connections, connections.length - 1);

  return {
    convex,
    sent,
    goTo: (href: string) => act(() => router.navigate({ href })),
    goBack: async () => {
      act(() => router.history.back());
      await settled();
    },
    /** Sends a new result to a query the client still subscribes to, and nothing for one it has ended. */
    update: async (udfPath: string, value: string) => {
      connection().transition(
        { querySet: connection().querySet, ts: TIMESTAMPS.updated },
        [...queries].flatMap(([queryId, name]) =>
          name === udfPath
            ? [
                {
                  type: "QueryUpdated" as const,
                  queryId,
                  value,
                  logLines: [],
                  journal: null,
                },
              ]
            : [],
        ),
      );
      await settled();
    },
    /** Drops the connection, and waits until the client tries again, which only succeeds after the returned function is called. */
    loseConnection: async () => {
      const network = Promise.withResolvers<void>();
      const before = attempts;
      reachable = network.promise;
      connection().close();
      await vi.waitUntil(() => attempts > before, { interval: 1, timeout: 3000 });

      return async () => {
        network.resolve();
        await settled();
      };
    },
    signsInAgain: () =>
      vi.waitUntil(() => sent.filter((entry) => entry.startsWith("sign in")).length > 1, {
        interval: 1,
        timeout: 3000,
      }),
  };
}

/** Long enough for the server's answers to reach the page and be acted on. */
async function settled() {
  await act(async () => {
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(30);

      return;
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 30);
    });
  });
}

/** Tells the page that another tab changed the session, as Better Auth does. */
function changeSessionInAnotherTab(id: string | null) {
  browserSession = id;
  window.dispatchEvent(
    Object.assign(new Event("storage"), {
      key: "better-auth.message",
      newValue: JSON.stringify({ event: "session", data: { trigger: "getSession" } }),
    }),
  );
}

const OPENED = ["connect", "sign in ana-1", ...ASKED];

test("the page's own queries take over the early ones, so Convex is sent each once and keeps it", async () => {
  const page = await openPage();
  await settled();

  const taken = [
    page.convex.watchQuery(api.users.current, {}),
    page.convex.watchQuery(api.memberships.current, {}),
    page.convex.watchQuery(api.organizations.get, {}),
    page.convex.watchQuery(api.events.queries.getById, { eventId: asId<"events">("event") }),
  ].map((query) => query.onUpdate(() => {}));

  expect(page.sent).toEqual(OPENED);

  await page.goTo("/dashboard/events");
  expect(page.sent).toEqual([...OPENED, "end registrations:listPage"]);

  for (const end of taken) end();
  expect(page.sent).toEqual([...OPENED, "end registrations:listPage", ...ENDED.slice(0, -1)]);
});

test("leaving after the early queries timed out ends nothing the page still uses", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const page = await openPage();
  await settled();
  const current = page.convex.watchQuery(api.users.current, {});
  const end = current.onUpdate(() => {});

  await act(() => vi.advanceTimersByTimeAsync(31_000));
  expect(page.sent).toEqual([...OPENED, ...ENDED.slice(1)]);

  await page.goTo("/dashboard/events");
  await page.goBack();
  await page.update("users:current", "Updated");

  expect(page.sent).toEqual([...OPENED, ...ENDED.slice(1)]);
  expect(current.localQueryResult()).toBe("Updated");
  end();
  expect(page.sent.at(-1)).toBe("end users:current");
});

test.each([
  ["before the page connects", false],
  ["once it has connected", true],
])("leaving %s ends early queries that nothing took over", async (_when, connects) => {
  const page = await openPage();

  if (connects) await settled();

  await page.goTo("/dashboard/events");
  await settled();

  expect(page.sent).toEqual(connects ? [...OPENED, ...ENDED] : ["connect", "sign in ana-1"]);
});

test("leaving while the connection is down leaves nothing to ask again", async () => {
  const page = await openPage();
  await settled();
  const reconnect = await page.loseConnection();

  await page.goTo("/dashboard/events");
  await reconnect();

  expect(page.sent).toEqual([...OPENED, "connect", "sign in ana-1"]);
});

test("a lost connection asks again as the same person", async () => {
  const page = await openPage();
  await settled();
  const reconnect = await page.loseConnection();
  await reconnect();

  expect(page.sent).toEqual([...OPENED, ...OPENED]);
});

test.each(["/dashboard/events", "/"])(
  "filtering, going to %s and coming Back never asks for the opening list again",
  async (elsewhere) => {
    const page = await openPage();
    await settled();

    await page.goTo(`${PARTICIPANTS}?checkIn=in`);
    await page.goTo(elsewhere);
    await page.goBack();

    expect(page.sent).toEqual([...OPENED, ...ENDED]);
  },
);

test.each([
  ["the same person", "ana-1"],
  ["another person", "ben-1"],
])(
  "a refused token renewed for %s ends the early queries before it is used",
  async (_whose, next) => {
    sessionServer = new Promise(() => {});
    const page = await openPage({ refusals: 1 });
    browserSession = next;
    await act(() => page.signsInAgain());
    await settled();

    expect(page.sent).toEqual([...OPENED, "connect", `sign in ${next}`]);
  },
);

test("a refused token that cannot be renewed ends the early queries, so none is sent signed out", async () => {
  sessionServer = new Promise(() => {});
  const page = await openPage({ refusals: 1 });
  browserSession = null;
  await vi.waitUntil(() => page.sent.length > OPENED.length, { interval: 1, timeout: 3000 });
  await settled();

  expect(page.sent).toEqual([...OPENED, "connect"]);
});

test.each([
  ["another person", "ben-1", ["sign out", "sign in ben-1"]],
  ["the same person signed in again", "ana-2", ["sign out", "sign in ana-2"]],
  ["nobody", null, ["sign out"]],
])(
  "when the browser's session turns out to be %s's, the early queries end first",
  async (_whose, next, then) => {
    const answered = Promise.withResolvers<void>();
    sessionServer = answered.promise;
    const page = await openPage();
    await settled();
    browserSession = next;
    answered.resolve();
    await settled();

    expect(page.sent).toEqual([...OPENED, ...ENDED, ...then]);
  },
);

test("when another tab signs somebody else in, the early queries end first", async () => {
  const page = await openPage();
  await settled();
  changeSessionInAnotherTab("ben-1");
  await settled();
  changeSessionInAnotherTab("ana-1");
  await settled();

  expect(page.sent).toEqual([
    ...OPENED,
    ...ENDED,
    "sign out",
    "sign in ben-1",
    "sign out",
    "sign in ana-1",
  ]);
});

test("React's development remount leaves one of each early query", async () => {
  const page = await openPage({ strict: true });
  await settled();

  const ended = page.sent.filter((entry) => entry.startsWith("end"));
  expect(page.sent.filter((entry) => entry.startsWith("ask"))).toHaveLength(5 + ended.length);
  expect(page.sent.slice(-5)).toEqual(ASKED);
});

test("a page without a Convex token asks nothing early", async () => {
  const page = await openPage({ token: "" });
  await settled();

  expect(page.sent).toEqual(["connect", "sign in ana-1"]);
});

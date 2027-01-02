// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { Redacted } from "effect";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { fakeConvexServer } from "@/lib/convex-server-test-helper";
import { endSessionStore } from "@/lib/end-session-store-test-helper";
import type { RouterContext } from "@/lib/router-context";
import { asId } from "@/shared/ids";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const EVENT_ID = asId<"events">("event");

const EARLY_NAMES = ["events/queries:getById", "users:current"];

/** The Better Auth session the browser's cookie holds, which another tab can change. */
let browserSession: string | null;
let tokensMade: number;

/** A Convex token for a Better Auth session such as `ana-1`, which belongs to `ana`, different each time. */
function convexToken(sessionId: string) {
  tokensMade += 1;
  const iat = 1_800_000_000 + tokensMade;
  const payload = { sub: sessionId.replace(/-.*/, ""), sessionId, iat, exp: iat + 900 };

  return `header.${btoa(JSON.stringify(payload))}.signature`;
}

beforeEach(() => {
  browserSession = "ana-1";
  tokensMade = 0;
  vi.resetModules();

  vi.stubGlobal("fetch", (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);

    if (url.includes("/convex/token")) {
      return Promise.resolve(
        Response.json({ token: browserSession && convexToken(browserSession) }),
      );
    }

    return Promise.resolve(
      Response.json(
        browserSession && {
          session: { id: browserSession, expiresAt: "2030-01-01T00:00:00.000Z" },
          user: { id: "user" },
        },
      ),
    );
  });
});

/** Opens a dashboard page the server rendered for `ana-1`, with the app's own auth provider and Convex client. */
async function openPage() {
  const { AppAuthProvider } = await import("@/lib/auth");
  const { convex } = await import("@/lib/convex");
  const { useEarlyQueries } = await import("@/lib/use-early-queries");

  /** Each query Convex answered, with the session it was answered for. */
  const answered: string[] = [];

  const { server, WebSocket } = fakeConvexServer(({ udfPath }, session) => {
    answered.push(`${udfPath} for ${session}`);

    return `${udfPath} for ${session}`;
  });

  vi.stubGlobal("WebSocket", WebSocket);
  const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});

  const earlyQueries: RouterContext["earlyQueries"] = [
    { name: "users:current", args: {} },
    { name: "events/queries:getById", args: { eventId: EVENT_ID } },
  ];

  function Dashboard() {
    useEarlyQueries(earlyQueries);

    return null;
  }

  const router = createRouter({
    history: createMemoryHistory(),
    context: { pageConvexToken: { value: Redacted.make(convexToken("ana-1")) } },
    routeTree: createRootRouteWithContext<Pick<RouterContext, "pageConvexToken">>()({
      component: () => (
        <AppAuthProvider>
          <Dashboard />
        </AppAuthProvider>
      ),
    }),
  });

  const root = createRoot(document.createElement("div"));

  root.render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );

  onTestFinished(async () => {
    vi.useRealTimers();
    root.unmount();
    await endSessionStore();
    await convex.close();
    reload.mockRestore();
    vi.unstubAllGlobals();
  });

  const user = convex.watchQuery(api.users.current, {});
  const event = convex.watchQuery(api.events.queries.getById, { eventId: EVENT_ID });

  await vi.waitUntil(() => event.localQueryResult() !== undefined, { interval: 1, timeout: 3000 });

  return { answered, convex, earlyQueries, event, reload, server, user };
}

const early = (session: string | null) => EARLY_NAMES.map((name) => `${name} for ${session}`);

/** The answers Convex gave for each session, once each and in order of name. */
const distinct = (answers: string[]) => [...new Set(answers)].toSorted();

/** Long enough for the page to act on anything it was told. */
const settled = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 50);
  });

test("the listed queries go out once the page's person is signed in, and only the first time", async () => {
  const { answered, earlyQueries, event, user } = await openPage();

  expect(distinct(answered)).toEqual(early("ana-1"));
  expect(event.localQueryResult()).toBe("events/queries:getById for ana-1");
  expect(user.localQueryResult()).toBe("users:current for ana-1");
  expect(earlyQueries).toEqual([]);
});

test("the early queries end after 30 seconds, except those the page took over", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  const { answered, event, server, user } = await openPage();
  const leave = user.onUpdate(() => {});

  await vi.advanceTimersByTimeAsync(31_000);
  expect(event.localQueryResult()).toBeUndefined();

  answered.length = 0;
  server.drop();
  server.restore();
  await vi.waitUntil(() => answered.length > 0, { interval: 1, timeout: 3000 });

  expect(distinct(answered)).toEqual(["users:current for ana-1"]);
  leave();
});

const PERSON_CHANGES: [string, (page: Awaited<ReturnType<typeof openPage>>) => void][] = [
  ["Convex refuses the page's token", ({ server }) => server.rejectToken()],
  [
    "another tab signs in",
    () =>
      window.dispatchEvent(
        Object.assign(new Event("storage"), {
          key: "better-auth.message",
          newValue: JSON.stringify({ event: "session", data: { trigger: "getSession" } }),
        }),
      ),
  ],
];

test.each(PERSON_CHANGES)(
  "when %s and the browser is somebody else's, no early query goes out as them",
  async (_what, change) => {
    const page = await openPage();
    browserSession = "ben-1";
    change(page);
    await vi.waitUntil(() => page.reload.mock.calls.length > 0, { interval: 1, timeout: 3000 });
    await settled();

    expect(page.server.signedIn).not.toContain("ben-1");
    expect(page.answered.filter((answer) => answer.endsWith("ben-1"))).toEqual([]);
  },
);

test("a token renewed for the same person asks again as them", async () => {
  const { answered, server } = await openPage();
  answered.length = 0;
  server.rejectToken();
  await vi.waitUntil(() => answered.length > 0, { interval: 1, timeout: 3000 });
  await settled();

  expect(distinct(answered)).toEqual(early("ana-1"));
});

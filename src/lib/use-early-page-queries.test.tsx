import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { Redacted, Result } from "effect";
import { act, StrictMode, useState } from "react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { renderHook } from "@/lib/render-hook-test-helper";
import type { OpeningPage } from "@/lib/router-context";
import { useEarlyPageQueries } from "@/lib/use-early-page-queries";
import { asId } from "@/shared/ids";
import { parseJson } from "@/shared/json";

const sentMessage = z.object({
  type: z.string(),
  newVersion: z.number().optional(),
  modifications: z
    .array(
      z.object({
        type: z.enum(["Add", "Remove"]),
        queryId: z.number(),
        udfPath: z.string().optional(),
        args: z.array(z.json()).default([]),
      }),
    )
    .default([]),
});

const TOKEN = `header.${btoa(JSON.stringify({ iat: 1_800_000_000, exp: 1_800_000_900 }))}.signature`;

const signedIn: PageConvexToken = { value: Redacted.make(TOKEN) };

const EVENT_PATH = "/dashboard/events/event";

/** An event page whose loaders list the organisation, which the dashboard asks for too, and two queries of its own. */
const eventPage: OpeningPage = {
  pathname: EVENT_PATH,
  queries: [
    { name: "organizations:get", args: {} },
    { name: "events/queries:getById", args: { eventId: "event" } },
    { name: "analytics:forEvent", args: { eventId: "event" } },
  ],
};

const PAGE_QUERIES = [
  ["users:current", {}],
  ["memberships:current", {}],
  ["organizations:get", {}],
  ["events/queries:getById", { eventId: "event" }],
  ["analytics:forEvent", { eventId: "event" }],
];

const SIGNED_IN_VERSION = { querySet: 0, identity: 1, ts: "AQAAAAAAAAA=" };

let unmountPage: (() => void) | undefined;

afterEach(() => {
  unmountPage?.();
  unmountPage = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Opens a dashboard page with the real Convex client, and records what it asks of a server that accepts or refuses its token. */
function openPage({
  openingPage = eventPage,
  pageConvexToken = signedIn,
  refusesToken = false,
  strict = false,
}: {
  openingPage?: OpeningPage | undefined;
  pageConvexToken?: PageConvexToken;
  refusesToken?: boolean;
  strict?: boolean;
} = {}) {
  const connections: z.infer<typeof sentMessage>[][] = [];
  const networkReturns = Promise.withResolvers<void>();
  let attempts = 0;
  let sendUpdate: ((udfPath: string, value: string) => void) | undefined;

  class ServerSocket {
    onopen: (() => void) | undefined;
    onclose: ((event: { code: number; reason: string }) => void) | undefined;
    onmessage: ((event: { data: string }) => void) | undefined;
    readonly received: z.infer<typeof sentMessage>[] = [];
    querySet = 0;

    constructor() {
      attempts += 1;
      sendUpdate = (udfPath, value) => this.sendUpdate(udfPath, value);

      const reachable = attempts === 1 ? Promise.resolve() : networkReturns.promise;

      void this.open(reachable);
    }

    async open(reachable: Promise<void>) {
      await reachable;
      connections.push(this.received);
      this.onopen?.();
    }

    send(text: string) {
      const message = sentMessage.parse(Result.getOrThrow(parseJson(text)));
      this.received.push(message);

      if (message.newVersion !== undefined) this.querySet = message.newVersion;

      if (message.type !== "Authenticate") return;

      const answer = refusesToken
        ? { type: "AuthError", error: "Expired", baseVersion: 0, authUpdateAttempted: true }
        : {
            type: "Transition",
            startVersion: { querySet: 0, identity: 0, ts: "AAAAAAAAAAA=" },
            endVersion: SIGNED_IN_VERSION,
            modifications: [],
          };

      setTimeout(() => act(() => this.onmessage?.({ data: JSON.stringify(answer) })), 0);
    }

    /** Sends a new result to a query the client still subscribes to, and nothing for one it has ended. */
    sendUpdate(udfPath: string, value: string) {
      const changes = this.received.flatMap(({ modifications }) => modifications);
      const ended = new Set(changes.flatMap((c) => (c.type === "Remove" ? [c.queryId] : [])));

      const modifications = changes
        .filter((c) => c.udfPath === udfPath && !ended.has(c.queryId))
        .map(({ queryId }) => ({
          type: "QueryUpdated",
          queryId,
          value,
          logLines: [],
          journal: null,
        }));

      const endVersion = { querySet: this.querySet, identity: 1, ts: "AgAAAAAAAAA=" };

      const update = {
        type: "Transition",
        startVersion: SIGNED_IN_VERSION,
        endVersion,
        modifications,
      };

      this.onmessage?.({ data: JSON.stringify(update) });
    }

    close() {
      setTimeout(() => this.onclose?.({ code: 1000, reason: "" }), 0);
    }
  }

  vi.stubGlobal("WebSocket", ServerSocket);

  const convex = new ConvexReactClient("https://happy-animal-123.convex.cloud", {
    initialAuthTokenReuse: true,
    unsavedChangesWarning: false,
    logger: false,
  });

  onTestFinished(() => convex.close());

  const auth = {
    isLoading: false,
    isAuthenticated: true,
    fetchAccessToken: ({ forceRefreshToken }: { forceRefreshToken: boolean }) =>
      Promise.resolve(forceRefreshToken ? null : TOKEN),
  };

  const useAuth = () => auth;

  const page = renderHook(
    () => {
      const [pathname, setPathname] = useState(EVENT_PATH);
      useEarlyPageQueries({ pathname, openingPage, pageConvexToken });

      return { leave: () => setPathname("/dashboard/events") };
    },
    ({ children }: PropsWithChildren) => {
      const provider = (
        <ConvexProviderWithAuth client={convex} useAuth={useAuth}>
          {children}
        </ConvexProviderWithAuth>
      );

      return strict ? <StrictMode>{provider}</StrictMode> : provider;
    },
  );

  unmountPage = page.unmount;

  const changes = (connection: number) =>
    (connections[connection] ?? []).flatMap(({ modifications }) => modifications);

  return {
    convex,
    leave: () => act(() => page.current().leave()),
    /** The queries sent over a connection, in order, repeats included. */
    asked: (connection = 0) =>
      changes(connection)
        .filter(({ type }) => type === "Add")
        .map(({ udfPath, args }) => [udfPath, args[0]]),
    ended: (connection = 0) => changes(connection).filter(({ type }) => type === "Remove").length,
    update: (udfPath: string, value: string) => act(() => sendUpdate?.(udfPath, value)),
    /** Waits until the client tries to connect again, which only succeeds after `reconnect`. */
    reconnecting: () => vi.waitUntil(() => attempts === 2, { interval: 1, timeout: 3000 }),
    reconnect: () => networkReturns.resolve(),
  };
}

/** Long enough for the server's answers to reach the page and be acted on. */
const settled = () =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 30);
    });
  });

test("the page's own queries take over the early ones, so Convex is sent each once and keeps it", async () => {
  const page = openPage();
  await settled();

  const taken = [
    page.convex.watchQuery(api.users.current, {}),
    page.convex.watchQuery(api.memberships.current, {}),
    page.convex.watchQuery(api.organizations.get, {}),
    page.convex.watchQuery(api.events.queries.getById, { eventId: asId<"events">("event") }),
    page.convex.watchQuery(api.analytics.forEvent, { eventId: asId<"events">("event") }),
  ].map((query) => query.onUpdate(() => {}));

  expect(page.asked()).toEqual(PAGE_QUERIES);
  expect(page.ended()).toBe(0);

  page.leave();
  expect(page.ended()).toBe(0);

  for (const end of taken) end();
  expect(page.ended()).toBe(5);
});

test("leaving after the early queries timed out ends nothing the page still uses", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const page = openPage();
  await act(() => vi.advanceTimersByTimeAsync(30));
  const current = page.convex.watchQuery(api.users.current, {});
  const end = current.onUpdate(() => {});

  await act(() => vi.advanceTimersByTimeAsync(31_000));
  expect(page.ended()).toBe(4);

  page.leave();
  page.update("users:current", "Updated");

  expect(page.ended()).toBe(4);
  expect(current.localQueryResult()).toBe("Updated");
  end();
  expect(page.ended()).toBe(5);
});

test("leaving the page ends early queries that nothing took over", async () => {
  const page = openPage();
  await settled();
  expect(page.asked()).toHaveLength(5);

  page.leave();

  expect(page.ended()).toBe(5);
});

test("a refused token that cannot be renewed ends the early queries, so none is sent signed out", async () => {
  const page = openPage({ refusesToken: true });
  await page.reconnecting();
  await settled();
  page.reconnect();
  await settled();

  expect(page.asked(0)).toHaveLength(5);
  expect(page.asked(1)).toEqual([]);
});

test("React's development remount leaves one of each early query", async () => {
  const page = openPage({ strict: true });
  await settled();

  expect(page.asked()).toHaveLength(5 + page.ended());
  expect(page.asked().slice(-5)).toEqual(PAGE_QUERIES);
});

test("a page without a Convex token asks nothing early", async () => {
  const page = openPage({ pageConvexToken: {} });
  await settled();

  expect(page.asked()).toEqual([]);
});

test("a page opened elsewhere on the dashboard asks nothing early", async () => {
  const page = openPage({ openingPage: { ...eventPage, pathname: "/dashboard" } });
  await settled();

  expect(page.asked()).toEqual([]);
});

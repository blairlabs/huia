import { convexQuery } from "@convex-dev/react-query";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { Redacted, Result } from "effect";
import { act, StrictMode, useState } from "react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { useEarlyOverviewQueries } from "@/features/overview/use-early-overview-queries";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { renderHook } from "@/lib/render-hook-test-helper";
import { parseJson } from "@/shared/json";

const sentMessage = z.object({
  type: z.string(),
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

const OVERVIEW_QUERIES = [
  currentUserQuery(),
  convexQuery(api.memberships.current),
  organizationQuery(),
  convexQuery(api.events.queries.workingSetForOrg, {}),
  convexQuery(api.analytics.dailyRegistrationsForOrg, {}),
].map(({ queryKey: [, name, args] }) => [name, args]);

let unmountPage: (() => void) | undefined;

afterEach(() => {
  unmountPage?.();
  unmountPage = undefined;
  vi.unstubAllGlobals();
});

/** Opens a dashboard page with the real Convex client, and records what it asks of a server that accepts or refuses its token. */
function openPage({
  isOverview = true,
  pageConvexToken = signedIn,
  refusesToken = false,
  strict = false,
} = {}) {
  const connections: z.infer<typeof sentMessage>[][] = [];
  const networkReturns = Promise.withResolvers<void>();
  let attempts = 0;

  class ServerSocket {
    onopen: (() => void) | undefined;
    onclose: ((event: { code: number; reason: string }) => void) | undefined;
    onmessage: ((event: { data: string }) => void) | undefined;
    readonly received: z.infer<typeof sentMessage>[] = [];

    constructor() {
      attempts += 1;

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

      if (message.type !== "Authenticate") return;

      const version = { querySet: 0, identity: 0, ts: "AAAAAAAAAAA=" };

      const answer = refusesToken
        ? { type: "AuthError", error: "Expired", baseVersion: 0, authUpdateAttempted: true }
        : {
            type: "Transition",
            startVersion: version,
            endVersion: { ...version, identity: 1, ts: "AQAAAAAAAAA=" },
            modifications: [],
          };

      setTimeout(() => act(() => this.onmessage?.({ data: JSON.stringify(answer) })), 0);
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
      const [onOverview, setOnOverview] = useState(isOverview);
      useEarlyOverviewQueries({ isOverview: onOverview, pageConvexToken });

      return { leaveOverview: () => setOnOverview(false) };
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
    leaveOverview: () => act(() => page.current().leaveOverview()),
    /** The queries sent over a connection, in order, repeats included. */
    asked: (connection = 0) =>
      changes(connection)
        .filter(({ type }) => type === "Add")
        .map(({ udfPath, args }) => [udfPath, args[0]]),
    ended: (connection = 0) => changes(connection).filter(({ type }) => type === "Remove").length,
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

test("the overview's own queries take over the early ones, so Convex is sent each once and keeps it", async () => {
  const page = openPage();
  await settled();

  const taken = [
    page.convex.watchQuery(api.users.current, {}),
    page.convex.watchQuery(api.memberships.current, {}),
    page.convex.watchQuery(api.organizations.get, {}),
    page.convex.watchQuery(api.events.queries.workingSetForOrg, {}),
    page.convex.watchQuery(api.analytics.dailyRegistrationsForOrg, {}),
  ].map((query) => query.onUpdate(() => {}));

  expect(page.asked()).toEqual(OVERVIEW_QUERIES);
  expect(page.ended()).toBe(0);

  page.leaveOverview();
  expect(page.ended()).toBe(0);

  for (const end of taken) end();
  expect(page.ended()).toBe(5);
});

test("leaving the overview ends early queries that nothing took over", async () => {
  const page = openPage();
  await settled();
  expect(page.asked()).toHaveLength(5);

  page.leaveOverview();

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
  expect(page.asked().slice(-5)).toEqual(OVERVIEW_QUERIES);
});

test("a page without a Convex token asks nothing early", async () => {
  const page = openPage({ pageConvexToken: {} });
  await settled();

  expect(page.asked()).toEqual([]);
});

test("other dashboard pages do not ask for the overview", async () => {
  const page = openPage({ isOverview: false });
  await settled();

  expect(page.asked()).toEqual([]);
});

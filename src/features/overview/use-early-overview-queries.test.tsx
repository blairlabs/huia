import { convexQuery } from "@convex-dev/react-query";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { Redacted, Result } from "effect";
import type { PropsWithChildren } from "react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { useEarlyOverviewQueries } from "@/features/overview/use-early-overview-queries";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { renderHook } from "@/lib/render-hook-test-helper";
import { parseJson } from "@/shared/json";

afterEach(() => {
  vi.unstubAllGlobals();
});

const sentMessage = z.object({
  modifications: z.array(z.object({ udfPath: z.string(), args: z.array(z.json()) })).default([]),
});

/** Opens `pathname` and returns the queries the real Convex client sends on connecting, as the function path and arguments of each. */
async function earlyQueries(pathname: string, pageConvexToken: PageConvexToken) {
  vi.stubGlobal("window", { location: { pathname } });
  const connected = Promise.withResolvers<void>();
  const sent: string[] = [];

  class RecordingSocket {
    onopen: (() => void) | undefined;
    onclose: (() => void) | undefined;

    constructor() {
      setTimeout(() => {
        this.onopen?.();
        connected.resolve();
      }, 0);
    }

    send(message: string) {
      sent.push(message);
    }

    close() {
      this.onclose?.();
    }
  }

  vi.stubGlobal("WebSocket", RecordingSocket);

  const convex = new ConvexReactClient("https://happy-animal-123.convex.cloud", {
    unsavedChangesWarning: false,
  });

  const { unmount } = renderHook(
    () => useEarlyOverviewQueries(pageConvexToken),
    ({ children }: PropsWithChildren) => (
      <ConvexProvider client={convex}>{children}</ConvexProvider>
    ),
  );

  convex.connectionState();
  await connected.promise;
  unmount();
  await convex.close();

  return sent.flatMap((message) =>
    sentMessage
      .parse(Result.getOrThrow(parseJson(message)))
      .modifications.map(({ udfPath, args }) => [udfPath, args[0]]),
  );
}

const signedIn: PageConvexToken = { value: Redacted.make("token") };

test("the overview asks early for exactly the queries it reads, so Convex runs none of them twice", async () => {
  const read = [
    currentUserQuery(),
    convexQuery(api.memberships.current),
    organizationQuery(),
    convexQuery(api.events.queries.workingSetForOrg, {}),
    convexQuery(api.analytics.dailyRegistrationsForOrg, {}),
  ].map(({ queryKey: [, name, args] }) => [name, args]);

  expect(await earlyQueries("/dashboard", signedIn)).toEqual(read);
});

test("a page without a Convex token asks nothing before it has signed in", async () => {
  expect(await earlyQueries("/dashboard", {})).toEqual([]);
});

test("other dashboard pages do not ask for the overview", async () => {
  expect(await earlyQueries("/dashboard/events", signedIn)).toEqual([]);
});

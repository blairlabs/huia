import { convexQuery } from "@convex-dev/react-query";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { Redacted } from "effect";
import type { PropsWithChildren } from "react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { useEarlyOverviewQueries } from "@/features/overview/use-early-overview-queries";
import { currentUserQuery, organizationQuery } from "@/lib/convex-queries";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { renderHook } from "@/lib/render-hook-test-helper";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Opens `pathname` and returns the early queries it sends, as the function name and arguments of each. */
function earlyQueries(pathname: string, pageConvexToken: PageConvexToken) {
  vi.stubGlobal("window", { location: { pathname } });
  const convex = new ConvexReactClient("https://happy-animal-123.convex.cloud");
  const prewarmQuery = vi.spyOn(convex, "prewarmQuery").mockReturnValue();

  const { unmount } = renderHook(
    () => useEarlyOverviewQueries(pageConvexToken),
    ({ children }: PropsWithChildren) => (
      <ConvexProvider client={convex}>{children}</ConvexProvider>
    ),
  );

  unmount();

  return prewarmQuery.mock.calls.map(([{ query, args }]): [string, unknown] => [
    getFunctionName(query),
    args,
  ]);
}

const signedIn: PageConvexToken = { value: Redacted.make("token") };

test("the overview asks early for exactly the queries it reads, so Convex runs none of them twice", () => {
  const read = [
    currentUserQuery(),
    convexQuery(api.memberships.current),
    organizationQuery(),
    convexQuery(api.events.queries.workingSetForOrg, {}),
    convexQuery(api.analytics.dailyRegistrationsForOrg, {}),
  ].map(({ queryKey: [, name, args] }) => [name, args]);

  expect(earlyQueries("/dashboard", signedIn)).toEqual(read);
});

test("a page without a Convex token asks nothing before it has signed in", () => {
  expect(earlyQueries("/dashboard", {})).toEqual([]);
});

test("other dashboard pages do not ask for the overview", () => {
  expect(earlyQueries("/dashboard/events", signedIn)).toEqual([]);
});

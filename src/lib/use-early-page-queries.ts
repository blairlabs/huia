import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import type { AnyRouter } from "@tanstack/react-router";
import { useConvex } from "convex/react";
import type { ConvexReactClient } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { api } from "@/convex/_generated/api";
import { authClient, onConvexTokenRequest } from "@/lib/auth-client";
import { convexTokenSessionId } from "@/lib/page-convex-token";
import type { RouterContext } from "@/lib/router-context";

/** Longest the early queries stay subscribed for the page's own to take over, on a slow phone too. */
const EARLY_QUERY_MS = 30_000;

/** What the dashboard asks for around every page. */
const SHELL_QUERIES = [api.users.current, api.memberships.current, api.organizations.get];

/**
 * Subscribes to the opening queries until the page has had time to take over, or may no longer be
 * the same page or person's. The list is then gone for good, as it is in another person's session.
 */
function startEarlyPageQueries({
  convex,
  router,
  dashboardLoads,
  isPagesSession,
}: {
  convex: ConvexReactClient;
  router: AnyRouter;
  dashboardLoads: RouterContext["dashboardLoads"];
  isPagesSession: boolean;
}) {
  if (!isPagesSession) delete dashboardLoads.openingQueries;

  const { openingQueries } = dashboardLoads;

  if (!openingQueries) return;

  const unsubscribes = [
    ...SHELL_QUERIES.map((query) => convex.watchQuery(query, {})),
    ...openingQueries.map(({ name, args }) =>
      convex.watchQuery(makeFunctionReference<"query">(name), args),
    ),
  ].map((query) => query.onUpdate(() => {}));

  const unsubscribe = () => {
    for (const end of unsubscribes.splice(0)) end();
  };

  const finish = () => {
    delete dashboardLoads.openingQueries;
    unsubscribe();
  };

  const timer = setTimeout(finish, EARLY_QUERY_MS);
  const stopNavigation = router.subscribe("onBeforeNavigate", finish);
  const stopTokenRequest = onConvexTokenRequest(finish);

  return () => {
    clearTimeout(timer);
    stopNavigation();
    stopTokenRequest();
    unsubscribe();
  };
}

/**
 * Asks Convex for everything a dashboard page's loaders list as soon as the page the server rendered
 * connects, rather than one answer after another. Convex signs in with the page's token before it
 * asks, so a page without one asks as usual.
 *
 * The queries only ever go out as the person the page was rendered for, and once: they end, before
 * Convex signs in anybody else, when the browser's session is not the page's or it needs another
 * token. They also end at the first navigation.
 *
 * Only Convex's own client keeps the answers, for the page's queries to pick up. A refusal, such as
 * a Helper's on a page for Admins, therefore never reaches the screen or the query cache.
 */
export function useEarlyPageQueries({
  dashboardLoads,
  pageConvexToken: { value: token },
}: Pick<RouterContext, "dashboardLoads" | "pageConvexToken">): void {
  const convex = useConvex();
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  const sessionId = token && convexTokenSessionId(token);

  const isPagesSession =
    sessionId !== undefined && (isPending || session?.session.id === sessionId);

  useEffect(
    () => startEarlyPageQueries({ convex, router, dashboardLoads, isPagesSession }),
    [convex, router, dashboardLoads, isPagesSession],
  );
}

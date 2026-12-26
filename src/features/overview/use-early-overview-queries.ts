import { useEffect } from "react";
import { useConvex, useConvexAuth } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { PageConvexToken } from "@/lib/page-convex-token";

/** Longest the early queries stay subscribed for the overview's own to take over, on a slow phone too. */
const EARLY_QUERY_MS = 30_000;

/**
 * Asks Convex for everything the overview shows as soon as a page that opens on it connects, rather
 * than one answer after another. Convex signs in with the page's token before it asks, so a page
 * without one asks as usual. The early queries end when the person leaves the overview or their
 * sign-in ends.
 *
 * Only Convex's own client keeps the answers, for the overview's queries to pick up. A refusal, such
 * as a Helper's for the registrations, therefore never reaches the screen or the query cache.
 */
export function useEarlyOverviewQueries({
  isOverview,
  pageConvexToken,
}: {
  isOverview: boolean;
  pageConvexToken: PageConvexToken;
}): void {
  const convex = useConvex();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const isWanted = isOverview && (isLoading || isAuthenticated);

  useEffect(() => {
    if (!isWanted || !pageConvexToken.value) return;

    const unsubscribes = [
      api.users.current,
      api.memberships.current,
      api.organizations.get,
      api.events.queries.workingSetForOrg,
      api.analytics.dailyRegistrationsForOrg,
    ].map((query) => convex.watchQuery(query, {}).onUpdate(() => {}));

    const end = () => {
      for (const unsubscribe of unsubscribes.splice(0)) unsubscribe();
    };

    const timer = setTimeout(end, EARLY_QUERY_MS);

    return () => {
      clearTimeout(timer);
      end();
    };
  }, [convex, isWanted, pageConvexToken]);
}

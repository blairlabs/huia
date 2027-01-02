import { useEffect } from "react";
import { useConvex } from "convex/react";
import { makeFunctionReference } from "convex/server";
import type { RouterContext } from "@/lib/router-context";

/** Longest the early queries stay subscribed for the page's own to take over, on a slow phone too. */
const EARLY_QUERY_MS = 30_000;

/**
 * Asks Convex at once for everything a dashboard page's server render listed, rather than one answer
 * after another, and empties the list. The Convex client signs in with the page's token before it
 * asks, and never signs in a different person.
 *
 * Only that client keeps the answers, for the page's own queries to pick up. A refusal, such as a
 * Helper's on a page for Admins, therefore stays out of the query cache, which would remember it
 * after access is granted.
 */
export function useEarlyQueries(earlyQueries: RouterContext["earlyQueries"]): void {
  const convex = useConvex();

  useEffect(() => {
    for (const { name, args } of earlyQueries.splice(0)) {
      convex.prewarmQuery({
        query: makeFunctionReference<"query">(name),
        args,
        extendSubscriptionFor: EARLY_QUERY_MS,
      });
    }
  }, [convex, earlyQueries]);
}

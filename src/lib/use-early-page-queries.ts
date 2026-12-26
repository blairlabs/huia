import { useEffect } from "react";
import { useConvex, useConvexAuth } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { PageConvexToken } from "@/lib/page-convex-token";
import type { OpeningPage } from "@/lib/router-context";

/** Longest the early queries stay subscribed for the page's own to take over, on a slow phone too. */
const EARLY_QUERY_MS = 30_000;

/** What the dashboard asks for around every page. */
const SHELL_QUERIES = [api.users.current, api.memberships.current, api.organizations.get];

/**
 * Asks Convex for everything a dashboard page's loaders list as soon as a page that opens on it
 * connects, rather than one answer after another. Convex signs in with the page's token before it
 * asks, so a page without one asks as usual. The early queries end when the person leaves the page
 * or their sign-in ends.
 *
 * Only Convex's own client keeps the answers, for the page's queries to pick up. A refusal, such as
 * a Helper's on a page for Admins, therefore never reaches the screen or the query cache.
 */
export function useEarlyPageQueries({
  pathname,
  openingPage,
  pageConvexToken,
}: {
  pathname: string;
  openingPage: OpeningPage | undefined;
  pageConvexToken: PageConvexToken;
}): void {
  const convex = useConvex();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const isWanted = pathname === openingPage?.pathname && (isLoading || isAuthenticated);

  useEffect(() => {
    if (!isWanted || !openingPage || !pageConvexToken.value) return;

    const unsubscribes = [
      ...SHELL_QUERIES.map((query) => convex.watchQuery(query, {})),
      ...openingPage.queries.map(({ name, args }) =>
        convex.watchQuery(makeFunctionReference<"query">(name), args),
      ),
    ].map((query) => query.onUpdate(() => {}));

    const end = () => {
      for (const unsubscribe of unsubscribes.splice(0)) unsubscribe();
    };

    const timer = setTimeout(end, EARLY_QUERY_MS);

    return () => {
      clearTimeout(timer);
      end();
    };
  }, [convex, isWanted, openingPage, pageConvexToken]);
}

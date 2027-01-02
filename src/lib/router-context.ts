import type { QueryClient } from "@tanstack/react-query";
import type { JSONValue } from "convex/values";
import type { PageConvexToken } from "@/lib/page-convex-token";

/** Convex query a dashboard page needs as soon as it opens, as its server render sends it to the browser. */
export type EarlyQuery = { name: string; args: Record<string, JSONValue | undefined> };

/** Shared TanStack Router context holding the QueryClient, the page's Convex token and active dashboard route load state. */
export type RouterContext = {
  queryClient: QueryClient;
  pageConvexToken: PageConvexToken;
  /** Queries a dashboard page first asks Convex for: the server render lists it, and the browser empties it as soon as it asks. */
  earlyQueries: EarlyQuery[];
  dashboardLoads: {
    session?: AbortSignal;
    loadedFunctions?: Set<unknown>;
  };
};

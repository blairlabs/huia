import type { QueryClient } from "@tanstack/react-query";
import type { PageConvexToken } from "@/lib/page-convex-token";

/** Shared TanStack Router context holding the QueryClient, the page's Convex token and active dashboard route load state. */
export type RouterContext = {
  queryClient: QueryClient;
  pageConvexToken: PageConvexToken;
  dashboardLoads: {
    session?: AbortSignal;
    loadedFunctions?: Set<unknown>;
  };
};

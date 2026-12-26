import type { QueryClient } from "@tanstack/react-query";
import type { StreamedPageOverviewData } from "@/features/overview/use-page-overview-data";
import type { PageConvexToken } from "@/lib/page-convex-token";

/** Shared TanStack Router context holding the QueryClient, the page's Convex token and overview data, and active dashboard route load state. */
export type RouterContext = {
  queryClient: QueryClient;
  pageConvexToken: PageConvexToken;
  pageOverviewData: StreamedPageOverviewData;
  dashboardLoads: {
    session?: AbortSignal;
    loadedFunctions?: Set<unknown>;
  };
};

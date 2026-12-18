import type { QueryClient } from "@tanstack/react-query";

/** Shared TanStack Router context holding the QueryClient and active dashboard route load state. */
export type RouterContext = {
  queryClient: QueryClient;
  dashboardLoads: {
    session?: AbortSignal;
    loadedFunctions?: Set<unknown>;
  };
};

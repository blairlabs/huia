import type { QueryClient } from "@tanstack/react-query";

export type RouterContext = {
  queryClient: QueryClient;
  dashboardLoads: {
    session?: AbortSignal;
    loadedFunctions?: Set<unknown>;
  };
};

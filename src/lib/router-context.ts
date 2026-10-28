import type { QueryClient } from "@tanstack/react-query";

/** The router context every route loader gets, matching the TanStack Start guide. */
export type RouterContext = {
  queryClient: QueryClient;
};

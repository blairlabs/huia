import type { QueryClient } from "@tanstack/react-query";
import type { FunctionReference } from "convex/server";
import type { JSONValue, Value } from "convex/values";
import type { PageConvexToken } from "@/lib/page-convex-token";

/** Query key of `convexQuery` options: the Convex query, which is its name at runtime, and its arguments. */
export type ConvexQueryKey = readonly [
  "convexQuery",
  FunctionReference<"query">,
  Record<string, Value | undefined>,
];

/** What the loaders of the dashboard page at `pathname` ask Convex for, listed by its server render. */
export type OpeningPage = {
  pathname: string;
  queries: { name: string; args: Record<string, JSONValue> }[];
};

/** Shared TanStack Router context holding the QueryClient, the page's Convex token and active dashboard route load state. */
export type RouterContext = {
  queryClient: QueryClient;
  pageConvexToken: PageConvexToken;
  dashboardLoads: {
    session?: AbortSignal;
    loadedFunctions?: Set<unknown>;
    openingPage?: OpeningPage;
  };
};

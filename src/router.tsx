import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";
import { ConvexQueryClient } from "@convex-dev/react-query";
import { getFunctionName } from "convex/server";
import { Redacted } from "effect";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { api } from "@/convex/_generated/api";
import { convex } from "@/lib/convex";
import { receivePageConvexToken } from "@/lib/page-convex-token";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { preloadRouteComponents } from "@/lib/preload-route-components";
import type { RouterContext } from "@/lib/router-context";
import { quietConvexHttpClient } from "@/lib/server-convex-client";
import type { PublicCover } from "@/components/public/public-cover-styles";
import { routeTree } from "@/routeTree.gen";

/** Queries the dashboard asks for around every page, before the page's own. */
const SHELL_QUERIES = [api.users.current, api.memberships.current, api.organizations.get].map(
  (query) => ({ name: getFunctionName(query), args: {} }),
);

/** Reveals the token of a page being rendered, for the page to stream to the browser of the session it belongs to. */
async function revealPageConvexToken(
  pending: Promise<Redacted.Redacted | undefined>,
): Promise<string | undefined> {
  const token = await pending;

  return token && Redacted.value(token);
}

/**
 * Create a TanStack Router instance wired with a per-request Convex QueryClient, SSR query integration, and client route preloading.
 *
 * Server renders skip Convex's consistent queries: those first fetch a snapshot timestamp (`/api/query_ts`), one more serial round trip on every page that queries Convex.
 * Each query reads its own snapshot, so two queries of one render can disagree until the browser's subscription brings live data.
 *
 * @returns Configured TanStack Router instance.
 */
export function getRouter() {
  const convexQueryClient = new ConvexQueryClient(convex, {
    dangerouslyUseInconsistentQueriesDuringSSR: true,
  });

  if (import.meta.env.SSR) convexQueryClient.serverHttpClient = quietConvexHttpClient();

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: convexQueryClient.queryFn(),
        retry: false,
        throwOnError: true,
      },
    },
  });

  convexQueryClient.connect(queryClient);

  const pageConvexToken: PageConvexToken = {};
  const earlyQueries: RouterContext["earlyQueries"] = [];

  const router = createTanStackRouter({
    routeTree,
    context: {
      queryClient,
      pageConvexToken,
      earlyQueries,
      dashboardLoads: {},
    } satisfies RouterContext,
    dehydrate: () => ({
      convexToken: pageConvexToken.pending && revealPageConvexToken(pageConvexToken.pending),
      earlyQueries,
    }),
    hydrate: async ({ convexToken, earlyQueries: listed }) => {
      if (convexToken) pageConvexToken.value = await receivePageConvexToken(convexToken);

      if (pageConvexToken.value) earlyQueries.push(...SHELL_QUERIES, ...listed);
    },
    notFoundMode: "root",
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  setupRouterSsrQueryIntegration({ router, queryClient });

  if (typeof window !== "undefined") {
    preloadRouteComponents(router, window.location.pathname);
  }

  return router;
}

declare module "@tanstack/react-router" {
  /** TanStack Router module augmentation binding the router type globally for type-safe navigation. */
  interface Register {
    router: ReturnType<typeof getRouter>;
  }

  /** TanStack Router module augmentation allowing routes to declare a public cover variant via `staticData.cover`. */
  interface StaticDataRouteOption {
    cover?: PublicCover;
  }
}

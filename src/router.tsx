import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";
import { ConvexQueryClient } from "@convex-dev/react-query";
import { Redacted } from "effect";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import type { StreamedPageOverviewData } from "@/features/overview/use-page-overview-data";
import { convex } from "@/lib/convex";
import { receivePageConvexToken } from "@/lib/page-convex-token";
import type { PageConvexToken } from "@/lib/page-convex-token";
import { preloadRouteComponents } from "@/lib/preload-route-components";
import type { RouterContext } from "@/lib/router-context";
import { quietConvexHttpClient } from "@/lib/server-convex-client";
import type { PublicCover } from "@/components/public/public-cover-styles";
import { routeTree } from "@/routeTree.gen";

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
  const pageOverviewData: StreamedPageOverviewData = {};

  const router = createTanStackRouter({
    routeTree,
    context: {
      queryClient,
      pageConvexToken,
      pageOverviewData,
      dashboardLoads: {},
    } satisfies RouterContext,
    dehydrate: () => ({
      convexToken: pageConvexToken.pending && revealPageConvexToken(pageConvexToken.pending),
      overviewData: pageOverviewData.pending,
    }),
    hydrate: async ({ convexToken, overviewData }) => {
      const receivedOverviewData = overviewData?.catch(() => undefined);

      if (convexToken) pageConvexToken.value = await receivePageConvexToken(convexToken);

      if (pageConvexToken.value) pageOverviewData.pending = receivedOverviewData;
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

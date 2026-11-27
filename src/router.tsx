import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";
import { ConvexQueryClient } from "@convex-dev/react-query";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { convex } from "@/lib/convex";
import { preloadRouteComponents } from "@/lib/preload-route-components";
import type { RouterContext } from "@/lib/router-context";
import type { PublicCover } from "@/components/public/public-cover-styles";
import { routeTree } from "@/routeTree.gen";

export function getRouter() {
  const convexQueryClient = new ConvexQueryClient(convex);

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

  const router = createTanStackRouter({
    routeTree,
    context: { queryClient, dashboardLoads: {} } satisfies RouterContext,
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
  interface Register {
    router: ReturnType<typeof getRouter>;
  }

  interface StaticDataRouteOption {
    cover?: PublicCover;
  }
}

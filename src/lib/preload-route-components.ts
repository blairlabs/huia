import { reportUnexpectedError } from "@/lib/error-tracking";

type ChunkPreloadRouter<TRoutes, TRoute> = {
  matchRoutes: (pathname: string, search: Record<string, never>) => { routeId: string }[];
  routesById: { readonly [K in keyof TRoutes]: TRoute };
  loadRouteChunk: (route: TRoute) => Promise<void> | undefined;
};

/**
 * Best-effort preloads route code chunks matching `pathname`. A chunk that fails to load is left for
 * navigation to load again. Matching never throws for a bad path or search, so an error from it is a
 * defect: it is reported, and preloading is skipped rather than breaking router creation.
 */
export function preloadRouteComponents<TRoutes, TRoute>(
  router: ChunkPreloadRouter<TRoutes, TRoute>,
  pathname: string,
) {
  const routes = new Map<string, TRoute>(Object.entries<TRoute>(router.routesById));

  try {
    for (const match of router.matchRoutes(pathname, {})) {
      const route = routes.get(match.routeId);

      if (route) void router.loadRouteChunk(route)?.catch(() => undefined);
    }
  } catch (defect) {
    reportUnexpectedError(defect);
  }
}

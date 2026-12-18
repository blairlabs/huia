import type { AnyRoute } from "@tanstack/react-router";

type ChunkPreloadRouter<TRoutes> = {
  matchRoutes: (pathname: string, search: Record<string, never>) => { routeId: string }[];
  routesById: { readonly [K in keyof TRoutes]: AnyRoute };
  loadRouteChunk: (route: AnyRoute) => Promise<void> | undefined;
};

/** Best-effort preloads route code chunks matching `pathname`, ignoring any matching or chunk-loading errors. */
export function preloadRouteComponents<TRoutes>(
  router: ChunkPreloadRouter<TRoutes>,
  pathname: string,
) {
  const routes = new Map<string, AnyRoute>(Object.entries<AnyRoute>(router.routesById));

  try {
    for (const match of router.matchRoutes(pathname, {})) {
      const route = routes.get(match.routeId);

      if (route) void router.loadRouteChunk(route)?.catch(() => undefined);
    }
  } catch {
    void 0;
  }
}

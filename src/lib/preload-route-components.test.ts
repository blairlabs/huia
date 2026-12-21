import { expect, test, vi } from "vite-plus/test";
import { preloadRouteComponents } from "@/lib/preload-route-components";

type FakeRoute = { id: string };

const dashboard: FakeRoute = { id: "/dashboard" };

function routerMatching(matchRoutes: () => { routeId: string }[]) {
  return {
    matchRoutes,
    routesById: { "/dashboard": dashboard },
    loadRouteChunk: vi.fn<(route: FakeRoute) => Promise<void> | undefined>(() =>
      Promise.reject(new Error("Chunk failed to load")),
    ),
  };
}

test("starts loading the chunk of each matched route and leaves a failed load for navigation", () => {
  const router = routerMatching(() => [{ routeId: "/dashboard" }, { routeId: "/unknown" }]);

  preloadRouteComponents(router, "/dashboard");

  expect(router.loadRouteChunk).toHaveBeenCalledExactlyOnceWith(dashboard);
});

test("skips preloading instead of breaking router creation when matching throws", () => {
  const router = routerMatching(() => {
    throw new Error("Route tree is broken");
  });

  expect(() => preloadRouteComponents(router, "/dashboard")).not.toThrow();
  expect(router.loadRouteChunk).not.toHaveBeenCalled();
});

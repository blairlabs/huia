import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { Redacted } from "effect";
import { expect, test, vi } from "vite-plus/test";
import type { RouterContext } from "@/lib/router-context";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { routeTree } = await import("@/routeTree.gen");
const { Route: dashboardRoute } = await import("@/routes/dashboard/route");

dashboardRoute.options.beforeLoad = undefined;

/** Renders the dashboard page at `path` on the server, as far as its loaders. */
async function openOnServer(path: string) {
  const sent = vi.fn<() => Promise<never[]>>(() => Promise.resolve([]));

  const context: RouterContext = {
    queryClient: new QueryClient({ defaultOptions: { queries: { queryFn: sent } } }),
    pageConvexToken: { pending: Promise.resolve(Redacted.make("token")) },
    dashboardLoads: {},
  };

  const router = createRouter({
    routeTree,
    context,
    isServer: true,
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  await router.load();

  return { router, sent, openingPage: context.dashboardLoads.openingPage };
}

const { router: anyRouter } = await openOnServer("/dashboard");

const PAGES = new Set(
  Object.keys(anyRouter.routesByPath)
    .filter((path) => path.startsWith("/dashboard"))
    .map((path) => path.replaceAll("$", "").replace(/\/$/, "")),
);

test.each([...PAGES])(
  "the server render of %s lists its queries without sending any",
  async (path) => {
    const { sent, openingPage } = await openOnServer(path);

    expect(openingPage?.pathname).toBe(path);
    expect(openingPage?.queries).not.toEqual([]);
    expect(sent).not.toHaveBeenCalled();
  },
);

// @vitest-environment happy-dom
import { act } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { DashboardBreadcrumbs } from "@/components/shell/dashboard-breadcrumbs";
import { eventByIdQuery } from "@/lib/convex-queries";
import { asId } from "@/shared/ids";

test("a Helper's breadcrumbs have distinct keys and stay mounted when the Event name loads", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

  const queryClient = new QueryClient({
    defaultOptions: { queries: { queryFn: async () => await new Promise(() => {}) } },
  });

  queryClient.setQueryData(convexQuery(api.memberships.current).queryKey, {
    kind: "member",
    role: "helper",
  });

  const rootRoute = createRootRoute();

  const eventRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/dashboard/events/$event",
    component: DashboardBreadcrumbs,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([eventRoute]),
    history: createMemoryHistory({ initialEntries: ["/dashboard/events/workshop"] }),
  });

  await router.load();

  const container = document.createElement("div");
  const root = createRoot(container);

  onTestFinished(() => {
    act(() => root.unmount());
    queryClient.clear();
    consoleError.mockRestore();
    vi.unstubAllGlobals();
  });

  act(() => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
  });

  const loading = [...container.querySelectorAll("li")];

  await act(async () => {
    queryClient.setQueryData(eventByIdQuery(asId<"events">("workshop")).queryKey, {
      name: "Workshop",
    });
    await vi.waitFor(() => expect(container.textContent).toContain("Workshop"));
  });

  const loaded = [...container.querySelectorAll("li")];

  expect(consoleError).not.toHaveBeenCalled();
  expect(loaded).toHaveLength(5);
  expect(loaded.every((item, index) => item === loading[index])).toBe(true);
});

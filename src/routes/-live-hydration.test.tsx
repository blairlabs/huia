// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"enableJavaScriptEvaluation":true,"suppressInsecureJavaScriptEnvironmentWarning":true,"handleDisabledFileLoadingAsSuccess":true}}
import { ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { hydrate } from "@tanstack/react-router/ssr/client";
import { createRequestHandler } from "@tanstack/react-router/ssr/server";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import type { Value } from "convex/values";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import type { HydrationOptions } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { fakeConvexServer } from "@/lib/convex-server-test-helper";
import { endSessionStore } from "@/lib/end-session-store-test-helper";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

/**
 * What Convex answers to `udfPath`, with names ending in "before" or "after" a change to the data.
 * The event never fills up, because the waitlist form would load the spam check, which changes the
 * register page's server HTML in a later case.
 */
function answer(udfPath: string, changed: boolean): Value {
  const when = changed ? "after" : "before";

  const org = {
    _id: "org",
    name: `Wrenfield ${when}`,
    timeZone: "Pacific/Auckland",
    links: [],
    iconUrl: null,
    accentColor: changed ? "#0f766e" : "#b91c1c",
  };

  const event = {
    _id: "event",
    name: `Tech Night ${when}`,
    slug: "tech-night",
    status: "open",
    capacity: 10,
    spotsRemaining: changed ? 2 : 1,
    ticketPriceCents: 0,
    startDate: Date.UTC(2027, 0, 15),
    imageUrl: null,
    imageSrcSet: null,
  };

  switch (udfPath) {
    case "organizations:getPublicPage":
      return { org };
    case "organizations:listPublicEvents":
      return { page: [event], isDone: true, continueCursor: "" };
    default:
      return { event, org, fields: [] };
  }
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(null)));
  vi.stubGlobal("WebSocket", fakeConvexServer(({ udfPath }) => answer(udfPath, true)).WebSocket);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function pageRouter(isServer: boolean) {
  const [{ convex }, { routeTree }] = await Promise.all([
    import("@/lib/convex"),
    import("@/routeTree.gen"),
  ]);

  const convexQueryClient = new ConvexQueryClient(convex);

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: isServer
          ? ({ queryKey }) => answer(String(queryKey[1]), false)
          : convexQueryClient.queryFn(),
        retry: false,
      },
    },
  });

  if (!isServer) convexQueryClient.connect(queryClient);

  const router = createRouter({
    routeTree,
    isServer,
    context: { queryClient, pageConvexToken: {}, dashboardLoads: {} },
  });

  setupRouterSsrQueryIntegration({ router, queryClient });

  return { router, queryClient };
}

/** Renders `path` on the server and opens the answer in this window, which runs the scripts in it. */
async function openServerPage(path: string) {
  const { renderPage } = await import("@/lib/render-page");
  const { router } = await pageRouter(true);

  const response = await createRequestHandler({
    createRouter: () => router,
    request: new Request(`https://huia.example${path}`),
  })(renderPage);

  window.history.replaceState(null, "", path);
  document.open();
  // oxlint-disable-next-line typescript/no-deprecated -- it is the only way to open HTML in this window and run the scripts in it
  document.write(await response.text());
  document.close();
}

test.each([
  "/",
  "/events/tech-night",
  "/events/tech-night/register",
  "/events/tech-night/preview?token=secret",
])("%s keeps its server HTML when its data changes before it hydrates", async (path) => {
  await openServerPage(path);
  const heading = document.querySelector("h1");
  const { router, queryClient } = await pageRouter(false);
  onTestFinished(() => queryClient.clear());
  onTestFinished(endSessionStore);

  await hydrate(router);

  await vi.waitFor(() => {
    const loaded = queryClient.getQueryCache().getAll();

    expect(loaded).not.toHaveLength(0);
    expect(JSON.stringify(loaded.map((query) => query.state.data))).not.toContain("before");
  });

  expect(document.body.textContent).toContain("before");

  const onRecoverableError = vi.fn<NonNullable<HydrationOptions["onRecoverableError"]>>();

  const root = await act(() =>
    Promise.resolve(
      hydrateRoot(document, <RouterProvider router={router} />, { onRecoverableError }),
    ),
  );

  onTestFinished(() => act(() => root.unmount()));

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(heading).not.toBeNull();
  expect(document.querySelector("h1")).toBe(heading);
  expect(document.body.textContent).toContain("after");
  expect(document.body.textContent).not.toContain("before");
});

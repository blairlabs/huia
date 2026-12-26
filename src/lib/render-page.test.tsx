import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { createRequestHandler } from "@tanstack/react-router/ssr/server";
import { ConvexError } from "convex/values";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
import { renderPage } from "@/lib/render-page";
import { serverLogLines } from "@/lib/server-log-test-helper";

let logged: MockInstance<typeof console.error>;

beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Page = { loader?: () => void; component?: () => ReactNode; shell?: () => ReactNode };

/** Serves `/t/$token` as one page and reads the whole response. */
async function servePage({ loader, component, shell = () => <Outlet /> }: Page) {
  const createPageRouter = () => {
    const root = createRootRoute({ component: shell });

    const ticket = createRoute({
      getParentRoute: () => root,
      path: "/t/$token",
      loader,
      component,
      errorComponent: () => <p>Something went wrong</p>,
    });

    return createRouter({ routeTree: root.addChildren([ticket]), isServer: true });
  };

  const response = await createRequestHandler({
    createRouter: createPageRouter,
    request: new Request("https://huia.example/t/s3cret?cs=cs_live_abc"),
  })(renderPage);

  return { status: response.status, html: await response.text() };
}

const Boom = () => boom();

function boom(): never {
  throw new Error("invariant broken");
}

test("a page that renders logs nothing", async () => {
  const { status, html } = await servePage({ component: () => <p>Your ticket</p> });

  expect(status).toBe(200);
  expect(html).toContain("Your ticket");
  expect(logged).not.toHaveBeenCalled();
});

test("a loader that throws is one log line naming the route pattern", async () => {
  const { status, html } = await servePage({ loader: boom });

  expect(status).toBe(500);
  expect(html).toContain("Something went wrong");
  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({
      message: "Page could not be loaded",
      route: "/t/$token",
      method: "GET",
      status: 500,
      errorMessages: ["invariant broken"],
    }),
  ]);
  expect(JSON.stringify(serverLogLines(logged))).not.toMatch(/s3cret|cs_live/);
});

test("a loader that a Convex message refused is not logged", async () => {
  const { status } = await servePage({
    loader: () => {
      throw new ConvexError("Event not found");
    },
  });

  expect(status).toBe(500);
  expect(logged).not.toHaveBeenCalled();
});

test("a component that throws inside a Suspense boundary is one log line", async () => {
  await servePage({
    component: () => (
      <Suspense fallback={<p>Loading</p>}>
        <Boom />
      </Suspense>
    ),
  });

  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({
      message: "Page could not be rendered",
      route: "/t/$token",
      status: 200,
      errorMessages: ["invariant broken"],
    }),
  ]);
});

test("a page shell that throws rejects without a log line, for the server entry to log", async () => {
  await expect(servePage({ shell: boom })).rejects.toThrow("invariant broken");
  expect(logged).not.toHaveBeenCalled();
});

test("script code in data streamed with a page stays inside the page's own script", async () => {
  const name = "</script><script>alert(1)</script>";

  const response = await createRequestHandler({
    createRouter: () =>
      createRouter({
        routeTree: createRootRoute({
          component: () => (
            <>
              <p>Your events</p>
              <Scripts />
            </>
          ),
        }),
        isServer: true,
        dehydrate: () => ({ overview: Promise.resolve({ events: [{ name }] }) }),
      }),
    request: new Request("https://huia.example/"),
  })(renderPage);

  const html = await response.text();

  expect(html).toContain("alert(1)");
  expect(html).not.toContain("<script>alert(1)");
});

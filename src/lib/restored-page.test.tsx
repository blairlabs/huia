// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import type { PageConvexToken } from "@/lib/page-convex-token";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

function AuthState() {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return "Loading";

  return isAuthenticated ? "Signed in" : "Signed out";
}

/** Opens a page with the app's own auth provider, whose Convex client accepts any session Better Auth reports. */
async function openPage(session: { id: string } | null) {
  vi.resetModules();
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json(session && { session, user: {} })));

  const windowListeners = vi.spyOn(window, "addEventListener");
  const documentListeners = vi.spyOn(document, "addEventListener");
  const { AppAuthProvider } = await import("@/lib/auth");
  const { convex } = await import("@/lib/convex");
  const reload = vi.spyOn(window.location, "reload").mockReturnValue();
  const ensureUser = vi.spyOn(convex, "mutation").mockResolvedValue(null);
  vi.spyOn(convex, "clearAuth").mockReturnValue();
  const setAuth = vi.spyOn(convex, "setAuth");
  setAuth.mockImplementation((_fetchToken, onChange) => onChange?.(true));

  const router = createRouter({
    history: createMemoryHistory(),
    context: { pageConvexToken: {} },
    routeTree: createRootRouteWithContext<{ pageConvexToken: PageConvexToken }>()({
      component: () => (
        <AppAuthProvider>
          <AuthState />
        </AppAuthProvider>
      ),
    }),
  });

  const container = document.createElement("div");
  const root = createRoot(container);

  onTestFinished(() => {
    root.unmount();

    for (const [type, listener] of windowListeners.mock.calls) {
      window.removeEventListener(type, listener);
    }

    for (const [type, listener] of documentListeners.mock.calls) {
      document.removeEventListener(type, listener);
    }

    document.documentElement.hidden = false;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  root.render(<RouterProvider router={router} />);

  const shows = (text: string) =>
    vi.waitUntil(() => container.textContent === text, { interval: 1 });

  await shows(session ? "Signed in" : "Signed out");

  if (session) await vi.waitUntil(() => ensureUser.mock.calls.length > 0, { interval: 1 });

  return {
    reload,
    /** Has Convex report the person signed in or out, and waits until the page has caught up. */
    setSignedIn: async (isSignedIn: boolean) => {
      setAuth.mock.lastCall?.[1]?.(isSignedIn);
      await shows(isSignedIn ? "Signed in" : "Signed out");
    },
    isHidden: () => document.documentElement.hidden,
    /** Tells the page what the browser does: `persisted` when it is stored for Back or Forward, or brought back from there. */
    browser: (type: "pagehide" | "pageshow", persisted: boolean) => {
      window.dispatchEvent(Object.assign(new Event(type), { persisted }));
    },
  };
}

test("a signed-in page hides as the browser stores it, and loads again once when it is restored", async () => {
  const page = await openPage({ id: "session" });

  page.browser("pagehide", true);
  expect(page.isHidden()).toBe(true);
  expect(page.reload).not.toHaveBeenCalled();

  page.browser("pageshow", true);
  expect(page.isHidden()).toBe(true);
  expect(page.reload).toHaveBeenCalledOnce();
});

test("a page still hides and loads again once after signing out, in again and out", async () => {
  const page = await openPage({ id: "session" });

  await page.setSignedIn(false);
  await page.setSignedIn(true);
  await page.setSignedIn(false);
  page.browser("pagehide", true);
  page.browser("pageshow", true);

  expect(page.isHidden()).toBe(true);
  expect(page.reload).toHaveBeenCalledOnce();
});

test("a signed-in page that loads normally, goes for good or is only in the background is left alone", async () => {
  const page = await openPage({ id: "session" });

  page.browser("pageshow", false);
  document.dispatchEvent(new Event("visibilitychange"));
  page.browser("pagehide", false);

  expect(page.isHidden()).toBe(false);
  expect(page.reload).not.toHaveBeenCalled();
});

test("a page nobody signed in on is restored as it was", async () => {
  const page = await openPage(null);

  page.browser("pagehide", true);
  page.browser("pageshow", true);

  expect(page.isHidden()).toBe(false);
  expect(page.reload).not.toHaveBeenCalled();
});

// @vitest-environment happy-dom
import {
  createBrowserHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";

/** Tells the page it is about to be unloaded, and returns whether it asked the browser to prompt first. */
function asksBeforeUnload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);

  return event.defaultPrevented;
}

test("unsaved changes ask before the page unloads, unless it is hidden until it loads again", async () => {
  const history = createBrowserHistory();

  const router = createRouter({
    history,
    routeTree: createRootRoute({
      component: () => (
        <>
          <p>Form</p>
          <UnsavedChangesGuard when onDiscard={() => {}} />
        </>
      ),
    }),
  });

  const container = document.createElement("div");
  const root = createRoot(container);

  onTestFinished(() => {
    root.unmount();
    history.destroy();
    document.documentElement.hidden = false;
  });

  root.render(<RouterProvider router={router} />);
  await vi.waitUntil(() => container.textContent === "Form" && asksBeforeUnload(), { interval: 1 });

  document.documentElement.hidden = true;

  expect(asksBeforeUnload()).toBe(false);
});

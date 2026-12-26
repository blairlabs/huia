// @vitest-environment happy-dom
import { act, createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { usePageRollingQr } from "@/features/tickets/use-page-rolling-qr";
import { renderHook } from "@/lib/render-hook-test-helper";
import { itemAt } from "@/shared/item-at-test-helper";

const pageQr = Promise.resolve({
  payload: "events-ticket:v1:ticket:12345678",
  scannableForMs: 42_000,
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Renders the hook on the server, hydrates that page, and returns every render's value. */
function hydratePage() {
  const renders: ReturnType<typeof usePageRollingQr>[] = [];

  function Probe() {
    renders.push(usePageRollingQr(pageQr));

    return null;
  }

  const container = document.createElement("div");
  container.innerHTML = renderToString(createElement(Probe));
  const rendered = itemAt(renders, 0);
  let root: Root | undefined;

  act(() => {
    root = hydrateRoot(container, createElement(Probe));
  });

  return {
    rendered,
    current: () => itemAt(renders, renders.length - 1),
    rerender: () => act(() => root?.render(createElement(Probe))),
    unmount: () => act(() => root?.unmount()),
  };
}

test("the page's streamed Rolling QR code is used by the server render and the mount that hydrates it", () => {
  const { rendered, current, unmount } = hydratePage();

  expect(rendered.firstQr).toBe(pageQr);
  expect(current().firstQr).toBe(pageQr);
  unmount();
});

test("the streamed Rolling QR code never returns once the browser has asked for its own", () => {
  const { current, rerender, unmount } = hydratePage();

  act(() => current().dropFirstQr());
  rerender();

  expect(current().firstQr).toBeUndefined();
  unmount();
});

test("a mount after hydration ignores the streamed Rolling QR code, which may have expired", () => {
  const { current, unmount } = renderHook(() => usePageRollingQr(pageQr));

  expect(current().firstQr).toBeUndefined();
  unmount();
});

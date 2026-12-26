import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { usePageRollingQr } from "@/features/tickets/use-page-rolling-qr";
import { renderHook } from "@/lib/render-hook-test-helper";

const pageQr = Promise.resolve({
  payload: "events-ticket:v1:ticket:12345678",
  scannableForMs: 42_000,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("the page's streamed Rolling QR code is used while the page renders on the server", () => {
  const used = vi.fn<(qr: ReturnType<typeof usePageRollingQr>) => void>();

  function Probe() {
    used(usePageRollingQr(pageQr));

    return null;
  }

  renderToStaticMarkup(createElement(Probe));

  expect(used).toHaveBeenCalledExactlyOnceWith(pageQr);
});

test("a mount after hydration ignores the streamed Rolling QR code, which may have expired", () => {
  const { current, unmount } = renderHook(() => ({ shown: usePageRollingQr(pageQr) }));

  expect(current()).toEqual({ shown: undefined });
  unmount();
});

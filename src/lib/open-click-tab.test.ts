import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { openUrlInClickTab } from "@/lib/open-click-tab";
import type { OpenClickTabError } from "@/lib/open-click-tab";
import { shouldNeverHappen } from "@/shared/defects";

afterEach(() => {
  vi.unstubAllGlobals();
});

function failureOf<A>(result: Result.Result<A, OpenClickTabError>): OpenClickTabError {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

function tabDouble() {
  return { opener: "opener", location: { href: "" }, close: vi.fn<() => void>() };
}

test("opens the tab during the click and navigates it after loading", async () => {
  const tab = tabDouble();
  const open = vi.fn<() => typeof tab | null>(() => tab);
  vi.stubGlobal("window", { open });

  let finishLoading!: (url: string | null) => void;

  const loading = new Promise<string | null>((resolve) => {
    finishLoading = resolve;
  });

  const opening = openUrlInClickTab(() => loading, "Missing");

  expect(open).toHaveBeenCalledExactlyOnceWith("", "_blank");
  finishLoading("https://pay.stripe.com/receipt");
  const result = await opening;

  expect(Result.isSuccess(result)).toBe(true);
  expect(tab.opener).toBeNull();
  expect(tab.location.href).toBe("https://pay.stripe.com/receipt");
  expect(tab.close).not.toHaveBeenCalled();
});

test("closes the tab and returns a UrlUnavailable failure when no receipt URL is available", async () => {
  const tab = tabDouble();
  vi.stubGlobal("window", { open: () => tab });

  const failure = failureOf(
    await openUrlInClickTab(() => Promise.resolve(null), "Receipt missing"),
  );

  expect(failure._tag).toBe("OpenClickTabError");
  expect(failure).toMatchObject({
    operation: "openUrlInClickTab",
    reason: "UrlUnavailable",
    message: "Receipt missing",
  });
  expect(tab.close).toHaveBeenCalledExactlyOnceWith();
});

test("closes the tab and carries the cause when loading the receipt URL rejects", async () => {
  const tab = tabDouble();
  vi.stubGlobal("window", { open: () => tab });
  const cause = new Error("network unavailable");

  const failure = failureOf(
    await openUrlInClickTab(() => Promise.reject(cause), "Receipt missing"),
  );

  expect(failure._tag).toBe("OpenClickTabError");
  expect(failure).toMatchObject({
    operation: "openUrlInClickTab",
    reason: "LoadFailed",
    message: "Could not load the receipt link.",
    cause,
  });
  expect(tab.close).toHaveBeenCalledExactlyOnceWith();
});

test("does not start loading when the browser blocks the tab", async () => {
  const loadUrl = vi.fn<() => Promise<string | null>>();
  vi.stubGlobal("window", { open: () => null });

  const failure = failureOf(await openUrlInClickTab(loadUrl, "Receipt missing"));

  expect(failure._tag).toBe("OpenClickTabError");
  expect(failure).toMatchObject({
    operation: "openUrlInClickTab",
    reason: "PopupBlocked",
    message: "Your browser blocked the receipt tab. Allow pop-ups for this site, then try again.",
  });
  expect(loadUrl).not.toHaveBeenCalled();
});

test("lets an unexpected window.open throw propagate instead of reporting a blocked popup", async () => {
  const loadUrl = vi.fn<() => Promise<string | null>>();
  const cause = new DOMException("The operation is insecure.", "SecurityError");
  vi.stubGlobal("window", {
    open: () => {
      throw cause;
    },
  });

  await expect(openUrlInClickTab(loadUrl, "Receipt missing")).rejects.toBe(cause);
  expect(loadUrl).not.toHaveBeenCalled();
});

test("closes the tab and lets the defect propagate when clearing the opener throws", async () => {
  const loadUrl = vi.fn<() => Promise<string | null>>();
  const cause = new DOMException("The operation is insecure.", "SecurityError");
  const tab = tabDouble();

  Object.defineProperty(tab, "opener", {
    get: () => "opener",
    set: () => {
      throw cause;
    },
  });

  vi.stubGlobal("window", { open: () => tab });

  await expect(openUrlInClickTab(loadUrl, "Receipt missing")).rejects.toBe(cause);
  expect(tab.close).toHaveBeenCalledExactlyOnceWith();
  expect(loadUrl).not.toHaveBeenCalled();
});

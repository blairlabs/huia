import { afterEach, expect, test, vi } from "vite-plus/test";
import { openUrlInClickTab } from "@/lib/open-click-tab";

afterEach(() => {
  vi.unstubAllGlobals();
});

function tabDouble() {
  return { opener: "opener", location: { href: "" }, close: vi.fn<() => void>() };
}

test("opens the tab during the click and navigates it after loading", async () => {
  const tab = tabDouble();
  const open = vi.fn<() => typeof tab | null>(() => tab);
  vi.stubGlobal("window", { open });

  await expect(
    openUrlInClickTab(() => Promise.resolve("https://pay.stripe.com/receipt"), "Missing"),
  ).resolves.toBeUndefined();

  expect(open).toHaveBeenCalledExactlyOnceWith("", "_blank");
  expect(tab.opener).toBeNull();
  expect(tab.location.href).toBe("https://pay.stripe.com/receipt");
  expect(tab.close).not.toHaveBeenCalled();
});

test("closes the tab when receipt loading fails", async () => {
  const tab = tabDouble();
  vi.stubGlobal("window", { open: () => tab });

  await expect(openUrlInClickTab(() => Promise.resolve(null), "Receipt missing")).rejects.toThrow(
    "Receipt missing",
  );
  expect(tab.close).toHaveBeenCalledExactlyOnceWith();
});

test("does not start loading when the browser blocks the tab", async () => {
  const loadUrl = vi.fn<() => Promise<string | null>>();
  vi.stubGlobal("window", { open: () => null });

  await expect(openUrlInClickTab(loadUrl, "Receipt missing")).rejects.toThrow(
    "Your browser blocked the receipt tab.",
  );
  expect(loadUrl).not.toHaveBeenCalled();
});

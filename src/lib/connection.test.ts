import { afterEach, expect, test, vi } from "vite-plus/test";
import { ConnectionFailed, fetchOrConnectionFailed } from "@/lib/connection";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("marks a network failure as ConnectionFailed", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));

  await expect(fetchOrConnectionFailed("https://huia.example/api")).rejects.toBeInstanceOf(
    ConnectionFailed,
  );
});

test("rethrows an abort unchanged", async () => {
  const controller = new AbortController();
  const abort = new DOMException("The operation was aborted.", "AbortError");

  controller.abort();
  vi.stubGlobal("fetch", () => Promise.reject(abort));

  await expect(
    fetchOrConnectionFailed("https://huia.example/api", { signal: controller.signal }),
  ).rejects.toBe(abort);
});

import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { Redacted } from "effect";
import { receivePageConvexToken } from "@/lib/page-convex-token";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("a streamed Convex token reaches the browser's Convex client", async () => {
  const token = await receivePageConvexToken(Promise.resolve("a.b.c"));

  expect(token && Redacted.value(token)).toBe("a.b.c");
});

test("a page whose token stream breaks still hydrates, without a token", async () => {
  await expect(
    receivePageConvexToken(Promise.reject(new Error("stream closed"))),
  ).resolves.toBeUndefined();
});

test("a page whose token never arrives hydrates without it after two seconds", async () => {
  const hydrated = vi.fn<(token: Redacted.Redacted | undefined) => void>();
  void receivePageConvexToken(new Promise(() => {})).then(hydrated);

  await vi.advanceTimersByTimeAsync(1999);
  expect(hydrated).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  expect(hydrated).toHaveBeenCalledExactlyOnceWith(undefined);
});

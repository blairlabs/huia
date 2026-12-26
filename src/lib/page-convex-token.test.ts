import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { Redacted } from "effect";
import { convexTokenSessionId, receivePageConvexToken } from "@/lib/page-convex-token";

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

test("a Convex token names the session it was made for", () => {
  const claims = btoa(JSON.stringify({ sessionId: "s1", name: "~~~???" }))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

  expect(convexTokenSessionId(Redacted.make(`header.${claims}.signature`))).toBe("s1");
});

test.each(["", "a.b.c", `header.${btoa("{}")}.signature`])(
  "a token that names no session, %j, belongs to none",
  (token) => {
    expect(convexTokenSessionId(Redacted.make(token))).toBeUndefined();
  },
);

import { expect, test } from "vite-plus/test";
import { isNetworkFailure } from "./fetchFailure.ts";

test("a request that timed out is a network failure", () => {
  expect(isNetworkFailure(new DOMException("timed out", "TimeoutError"))).toBe(true);
});

test("a fetch failure with an underlying cause is a network failure", () => {
  expect(isNetworkFailure(new TypeError("fetch failed", { cause: new Error("refused") }))).toBe(
    true,
  );
});

test("a URL that cannot be parsed is not a network failure", () => {
  const cause = Object.assign(new TypeError("Invalid URL"), { code: "ERR_INVALID_URL" });

  expect(isNetworkFailure(new TypeError("Failed to parse URL", { cause }))).toBe(false);
});

test.each([
  ["a TypeError without a cause", new TypeError("invalid header value")],
  ["an abort that was not a timeout", new DOMException("aborted", "AbortError")],
  ["a plain Error", new Error("boom")],
  ["a string", "boom"],
])("%s is not a network failure", (_name, cause) => {
  expect(isNetworkFailure(cause)).toBe(false);
});

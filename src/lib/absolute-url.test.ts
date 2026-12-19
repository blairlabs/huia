import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { resolveAbsoluteUrl } from "@/lib/absolute-url";
import { shouldNeverHappen } from "@/shared/defects";

test("resolves a path against the page origin", () => {
  expect(Result.getOrThrow(resolveAbsoluteUrl("/events/summit", "https://huia.example"))).toBe(
    "https://huia.example/events/summit",
  );
});

test("fails with InvalidUrl, naming the path and origin, for the opaque null origin", () => {
  const failure = Result.match(resolveAbsoluteUrl("/events/summit", "null"), {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (error) => error,
  });

  expect(failure._tag).toBe("AbsoluteUrlError");
  expect(failure).toMatchObject({
    operation: "resolveAbsoluteUrl",
    reason: "InvalidUrl",
    path: "/events/summit",
    origin: "null",
  });
  expect(failure.cause).toBeInstanceOf(TypeError);
});

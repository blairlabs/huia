import { afterEach, expect, it, vi } from "@effect/vitest";
import { Effect } from "effect";
import { AllowlistClient, allowlistClientTestLayer } from "@/convex/lib/allowlistClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect(
  "allowlistClientTestLayer refuses refused.example and allows the rest without calling fetch",
  () =>
    Effect.gen(function* () {
      vi.stubGlobal("fetch", vi.fn());
      const endpoint = { url: "https://club.example.com/allowlist", secret: "secret" };
      const allowlist = yield* AllowlistClient;

      expect(yield* allowlist.check(endpoint, "ana@example.com")).toEqual({ kind: "allowed" });
      expect(yield* allowlist.check(endpoint, "Bea@Refused.Example")).toEqual({
        kind: "not-allowed",
      });
      expect(fetch).not.toHaveBeenCalled();
    }).pipe(Effect.provide(allowlistClientTestLayer)),
);

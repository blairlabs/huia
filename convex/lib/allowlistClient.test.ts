import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { AllowlistClient, allowlistClientTestLayer } from "@/convex/lib/allowlistClient";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("allowlistClientTestLayer refuses refused.example and allows the rest without calling fetch", async () => {
  vi.stubGlobal("fetch", vi.fn());
  const endpoint = { url: "https://club.example.com/allowlist", secret: "secret" };

  const verdicts = await Effect.runPromise(
    Effect.flatMap(AllowlistClient, (allowlist) =>
      Effect.all([
        allowlist.check(endpoint, "ana@example.com"),
        allowlist.check(endpoint, "Bea@Refused.Example"),
      ]),
    ).pipe(Effect.provide(allowlistClientTestLayer)),
  );

  expect(verdicts).toEqual([{ kind: "allowed" }, { kind: "not-allowed" }]);
  expect(fetch).not.toHaveBeenCalled();
});

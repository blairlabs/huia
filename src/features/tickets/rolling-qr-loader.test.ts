import { Result } from "effect";
import { describe, expect, it } from "vite-plus/test";
import { loadRollingQrTransition } from "@/features/tickets/rolling-qr-loader";
import type { RollingQrLoadError } from "@/features/tickets/rolling-qr-loader";
import { QR_REFRESH_BUFFER_MS } from "@/features/tickets/rolling-qr";
import { shouldNeverHappen } from "@/shared/defects";

function failureOf<A>(result: Result.Result<A, RollingQrLoadError>): RollingQrLoadError {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

describe("loadRollingQrTransition", () => {
  it("returns the payload transition when loading succeeds", async () => {
    const transition = Result.getOrThrow(
      await loadRollingQrTransition(() =>
        Promise.resolve({
          payload: "rolling-payload",
          expiresAt: 10_000,
          serverTime: 9_000,
        }),
      ),
    );

    expect(transition.state).toEqual({ kind: "ready", payload: "rolling-payload" });
    expect(transition.effects).toEqual([
      { type: "refreshAfter", delayMs: 1_000 + QR_REFRESH_BUFFER_MS },
    ]);
  });

  it("returns a typed failure carrying the rejection cause", async () => {
    const cause = new Error("network unavailable");
    const failure = failureOf(await loadRollingQrTransition(() => Promise.reject(cause)));

    expect(failure._tag).toBe("RollingQrLoadError");
    expect(failure).toMatchObject({
      operation: "loadRollingQrTransition",
      message: "Could not load the Rolling QR code payload; retrying automatically.",
      cause,
    });
  });

  it("lets a defect while applying the payload transition propagate", async () => {
    await expect(
      loadRollingQrTransition(() =>
        // @ts-expect-error -- Simulate a malformed runtime payload that breaks the transition.
        Promise.resolve({
          payload: "rolling-payload",
          expiresAt: Symbol("invalid"),
          serverTime: 0,
        }),
      ),
    ).rejects.toThrow(TypeError);
  });
});

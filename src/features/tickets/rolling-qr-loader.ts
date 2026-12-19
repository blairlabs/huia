import { Data, Result } from "effect";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { transitionRollingQr } from "@/features/tickets/rolling-qr";
import type { RollingQrTransition } from "@/features/tickets/rolling-qr";

type RollingQrPayload = FunctionReturnType<typeof api.tickets.issueRollingQrPayload>;

/** Expected failure when the Rolling QR payload request rejects. */
export class RollingQrLoadError extends Data.TaggedError("RollingQrLoadError")<{
  readonly operation: "loadRollingQrTransition";
  readonly message: string;
  readonly cause: unknown;
}> {}

async function requestRollingQrPayload(
  loadPayload: () => Promise<RollingQrPayload>,
): Promise<Result.Result<RollingQrPayload, RollingQrLoadError>> {
  try {
    return Result.succeed(await loadPayload());
  } catch (cause) {
    return Result.fail(
      new RollingQrLoadError({
        operation: "loadRollingQrTransition",
        message: "Could not load the Rolling QR code payload; retrying automatically.",
        cause,
      }),
    );
  }
}

/**
 * Requests a Rolling QR payload and returns its state transition, translating a rejected request
 * into a `RollingQrLoadError` while leaving transition defects to propagate.
 *
 * @returns The payload transition, or fails with `RollingQrLoadError` carrying the rejection cause.
 */
export async function loadRollingQrTransition(
  loadPayload: () => Promise<RollingQrPayload>,
): Promise<Result.Result<RollingQrTransition, RollingQrLoadError>> {
  const loaded = await requestRollingQrPayload(loadPayload);

  if (Result.isFailure(loaded)) return Result.fail(loaded.failure);

  return Result.succeed(transitionRollingQr({ type: "payload-received", ...loaded.success }));
}

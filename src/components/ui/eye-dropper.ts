import { Data, Result } from "effect";

/** Expected failure when the EyeDropper does not return a colour: `Cancelled` when the user dismissed it, `Failed` for any other rejection. */
export class EyeDropperError extends Data.TaggedError("EyeDropperError")<{
  readonly operation: "pickScreenColor";
  readonly reason: "Cancelled" | "Failed";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Opens an EyeDropper and returns the picked colour, translating the `AbortError` the browser
 * raises when the user dismisses it separately from other rejections.
 *
 * @returns The picked `sRGBHex` colour, or fails with `EyeDropperError`.
 */
export async function pickScreenColor(
  open: () => Promise<{ sRGBHex: string }>,
): Promise<Result.Result<string, EyeDropperError>> {
  try {
    return Result.succeed((await open()).sRGBHex);
  } catch (cause) {
    const cancelled = cause instanceof DOMException && cause.name === "AbortError";

    return Result.fail(
      new EyeDropperError({
        operation: "pickScreenColor",
        reason: cancelled ? "Cancelled" : "Failed",
        message: cancelled
          ? "The colour picker was dismissed. Open it again to pick a colour."
          : "The colour picker failed. Enter the colour as a hex value instead.",
        cause,
      }),
    );
  }
}

import { Data, Result } from "effect";

/** Failure returned when the ALTCHA spam check is not ready, fails to verify, or cannot load. */
export class SpamCheckError extends Data.TaggedError("SpamCheckError")<{
  readonly operation: "solveSpamCheck";
  readonly reason: "NotReady" | "Failed" | "LoadFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

const SPAM_CHECK_MESSAGES = {
  NotReady: "The ALTCHA widget was not ready to solve the spam check.",
  Failed: "The ALTCHA widget did not return a verified spam check payload.",
  LoadFailed: "The spam check could not load because the ALTCHA script failed to import.",
} satisfies Record<SpamCheckError["reason"], string>;

/**
 * Builds the failed spam check result for `reason`, so each reason has one diagnostic message.
 *
 * @returns A failure with a `SpamCheckError` carrying `reason`, its message and the optional `cause`.
 */
export function spamCheckFailure(reason: SpamCheckError["reason"], cause?: unknown) {
  return Result.fail(
    new SpamCheckError({
      operation: "solveSpamCheck",
      reason,
      message: SPAM_CHECK_MESSAGES[reason],
      cause,
    }),
  );
}

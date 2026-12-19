import { Data } from "effect";

/** Failure returned when the ALTCHA spam check is not ready, fails to verify, or cannot load. */
export class SpamCheckError extends Data.TaggedError("SpamCheckError")<{
  readonly operation: "solveSpamCheck";
  readonly reason: "NotReady" | "Failed" | "LoadFailed";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/// <reference types="node" />
import { Data, Result } from "effect";

const GiB = 1024 ** 3;

/** Compute default worker concurrency from `cores` and `availableBytes`, capped at half the cores and 1 per 6 GiB (minimum 1). */
export function defaultConcurrency(cores: number, availableBytes: number): number {
  return Math.max(1, Math.min(Math.floor(cores / 2), Math.floor(availableBytes / (6 * GiB))));
}

/** Failure returned when an environment variable that must hold a positive whole number holds something else. */
export class InvalidEnvIntegerError extends Data.TaggedError("InvalidEnvIntegerError")<{
  readonly operation: "positiveIntegerFromEnv";
  readonly reason: "NotPositiveInteger";
  readonly variable: string;
  readonly message: string;
}> {}

/**
 * Read a positive safe integer from `env[name]`.
 *
 * @returns The integer, `fallback` when the variable is unset or empty, or `InvalidEnvIntegerError` when it is not a whole number of 1 or more.
 */
export function positiveIntegerFromEnv(
  name: string,
  fallback: number,
  env: NodeJS.ProcessEnv = process.env,
): Result.Result<number, InvalidEnvIntegerError> {
  const raw = env[name];

  if (raw === undefined || raw === "") return Result.succeed(fallback);
  const value = Number(raw);

  if (!Number.isSafeInteger(value) || value < 1) {
    return Result.fail(
      new InvalidEnvIntegerError({
        operation: "positiveIntegerFromEnv",
        reason: "NotPositiveInteger",
        variable: name,
        message: `${name} must be a whole number of 1 or more, not "${raw}". Set it to such a number, or unset it to use the default.`,
      }),
    );
  }

  return Result.succeed(value);
}

/// <reference types="node" />
import { Data, Effect, Result, Semaphore } from "effect";

const GiB = 1024 ** 3;

/** Compute default worker concurrency from `cores` and `availableBytes`, capped at half the cores and 1 per 6 GiB (minimum 1). */
export function defaultConcurrency(cores: number, availableBytes: number): number {
  return Math.max(1, Math.min(Math.floor(cores / 2), Math.floor(availableBytes / (6 * GiB))));
}

/**
 * How much memory a step needs. A heavy step, such as lint or the test suite, takes 2 GB or more and counts against the budget from `defaultConcurrency`. A light step, such as format or fallow, peaks under 300 MB and runs beside the heavy ones.
 */
export type StepWeight = "heavy" | "light";

/**
 * Run `run` on each step, with up to `heavyConcurrency` heavy steps at once and the light steps one at a time beside them.
 *
 * @returns The results in the order of `steps`.
 */
export const forEachByWeight = Effect.fnUntraced(function* <
  S extends { readonly weight: StepWeight },
  A,
  E,
  R,
>(steps: ReadonlyArray<S>, heavyConcurrency: number, run: (step: S) => Effect.Effect<A, E, R>) {
  const lanes = {
    heavy: yield* Semaphore.make(heavyConcurrency),
    light: yield* Semaphore.make(1),
  };

  return yield* Effect.forEach(steps, (step) => lanes[step.weight].withPermit(run(step)), {
    concurrency: "unbounded",
  });
});

/** Failure returned when an environment variable that must hold a positive number holds something else. */
export class InvalidEnvNumberError extends Data.TaggedError("InvalidEnvNumberError")<{
  readonly operation: "positiveIntegerFromEnv" | "positiveNumberFromEnv";
  readonly reason: "NotPositiveInteger" | "NotPositiveNumber";
  readonly variable: string;
  readonly message: string;
}> {}

function positiveFromEnv(
  name: string,
  fallback: number,
  env: NodeJS.ProcessEnv,
  whole: boolean,
): Result.Result<number, InvalidEnvNumberError> {
  const raw = env[name];

  if (raw === undefined || raw === "") return Result.succeed(fallback);
  const value = Number(raw);

  const valid = whole
    ? Number.isSafeInteger(value) && value >= 1
    : Number.isFinite(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER;

  if (valid) {
    return Result.succeed(value);
  }

  return Result.fail(
    new InvalidEnvNumberError({
      operation: whole ? "positiveIntegerFromEnv" : "positiveNumberFromEnv",
      reason: whole ? "NotPositiveInteger" : "NotPositiveNumber",
      variable: name,
      message: whole
        ? `${name} must be a whole number of 1 or more, not "${raw}". Set it to such a number, or unset it to use the default.`
        : `${name} must be a number greater than 0, not "${raw}". Set it to such a number, or unset it to use the default.`,
    }),
  );
}

/**
 * Read a positive safe integer from `env[name]`.
 *
 * @returns The integer, `fallback` when the variable is unset or empty, or `InvalidEnvNumberError` when it is not a whole number of 1 or more.
 */
export function positiveIntegerFromEnv(
  name: string,
  fallback: number,
  env: NodeJS.ProcessEnv = process.env,
): Result.Result<number, InvalidEnvNumberError> {
  return positiveFromEnv(name, fallback, env, true);
}

/**
 * Read a finite number greater than 0, such as a fraction of a second, from `env[name]`.
 *
 * @returns The number, `fallback` when the variable is unset or empty, or `InvalidEnvNumberError` when it is not such a number.
 */
export function positiveNumberFromEnv(
  name: string,
  fallback: number,
  env: NodeJS.ProcessEnv = process.env,
): Result.Result<number, InvalidEnvNumberError> {
  return positiveFromEnv(name, fallback, env, false);
}

import { Effect, Predicate } from "effect";
import type { PlatformError } from "effect";

/** Return the Node errno `code` (such as `ENOENT`) carried by a thrown value, or `undefined` when it has none. */
export function errnoCode(cause: unknown): string | undefined {
  return cause instanceof Error && "code" in cause && Predicate.isString(cause.code)
    ? cause.code
    : undefined;
}

/**
 * Translates a `FileSystem` failure with `toError`, for use with `Effect.catchTag("PlatformError", …)`.
 *
 * @returns A handler that fails with the error `toError` builds from the errno code and the Node error, or dies when the platform rejected the argument itself, such as a path with a null byte.
 */
export function failWithErrno<E>(
  toError: (failure: { readonly errorCode: string | undefined; readonly cause: unknown }) => E,
) {
  return ({ reason }: PlatformError.PlatformError): Effect.Effect<never, E> =>
    Predicate.isTagged(reason, "BadArgument")
      ? Effect.die(reason)
      : Effect.fail(toError({ errorCode: errnoCode(reason.cause), cause: reason.cause }));
}

/** Dies with the Node error behind a `FileSystem` failure, for use with `Effect.catchTag("PlatformError", …)` where the failure is a defect. */
export function dieWithErrno({ reason }: PlatformError.PlatformError): Effect.Effect<never> {
  return Effect.die(reason.cause ?? reason);
}

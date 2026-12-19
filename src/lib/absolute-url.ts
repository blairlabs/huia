import { Data, Result } from "effect";

/** Expected failure when a path cannot be resolved against an origin, such as the opaque `"null"` origin of a sandboxed page. */
export class AbsoluteUrlError extends Data.TaggedError("AbsoluteUrlError")<{
  readonly operation: "resolveAbsoluteUrl";
  readonly reason: "InvalidUrl";
  readonly path: string;
  readonly origin: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Resolves `path` against `origin` into an absolute URL string.
 *
 * @returns The absolute URL, or fails with `AbsoluteUrlError` when the pair does not form a valid URL.
 */
export function resolveAbsoluteUrl(
  path: string,
  origin: string,
): Result.Result<string, AbsoluteUrlError> {
  try {
    return Result.succeed(new URL(path, origin).href);
  } catch (cause) {
    if (!(cause instanceof TypeError)) throw cause;

    return Result.fail(
      new AbsoluteUrlError({
        operation: "resolveAbsoluteUrl",
        reason: "InvalidUrl",
        path,
        origin,
        message: "The path could not be resolved against the page origin. Omit the link.",
        cause,
      }),
    );
  }
}

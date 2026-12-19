import { Predicate } from "effect";

/** Return the Node errno `code` (such as `ENOENT`) carried by a thrown value, or `undefined` when it has none. */
export function errnoCode(cause: unknown): string | undefined {
  return cause instanceof Error && "code" in cause && Predicate.isString(cause.code)
    ? cause.code
    : undefined;
}

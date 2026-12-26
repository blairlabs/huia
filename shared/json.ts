import * as Data from "effect/Data";
import * as Result from "effect/Result";

/** Recursive TypeScript representation of any valid JSON value. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/** Failure returned when a string cannot be parsed as valid JSON. */
export class JsonParseError extends Data.TaggedError("JsonParseError")<{
  readonly operation: "parseJson";
  readonly reason: "InvalidSyntax";
  readonly message: string;
  readonly cause: unknown;
}> {}

/**
 * Parse a JSON string into a `JsonValue`.
 *
 * @param text - The raw JSON text to parse.
 * @returns The parsed `JsonValue`, or fails with `JsonParseError` when `text` is not valid JSON.
 */
export function parseJson(text: string): Result.Result<JsonValue, JsonParseError> {
  try {
    // SAFETY: JSON.parse only produces strings, numbers, booleans, null, arrays, and plain objects of JSON values.
    // eslint-disable-next-line typescript/no-unsafe-type-assertion -- JSON.parse is typed as returning any in lib.es5.d.ts.
    return Result.succeed(JSON.parse(text) as JsonValue);
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      return Result.fail(
        new JsonParseError({
          operation: "parseJson",
          reason: "InvalidSyntax",
          message:
            "JSON text could not be parsed because its syntax is invalid. Supply valid JSON and retry.",
          cause,
        }),
      );
    }

    throw cause;
  }
}

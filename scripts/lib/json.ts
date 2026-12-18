import { z } from "zod";

/** Recursive TypeScript representation of any valid JSON value. */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

/** Parse a JSON string and validate the result against the recursive `JsonValue` schema. */
export function parseJson(text: string): JsonValue {
  return jsonValueSchema.parse(JSON.parse(text));
}

/** Narrow `value` to a non-null, non-array JSON object record. */
export function isRecord(value: unknown): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Narrow `value` to a `string`. */
export function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Narrow `value` to a `number`. */
export function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

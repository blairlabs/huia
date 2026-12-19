import type { JsonValue } from "../../shared/json.ts";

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

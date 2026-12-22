import { Predicate } from "effect";
import type { JsonValue } from "../../shared/json.ts";

/** Narrow `value` to a non-null, non-array JSON object record. `Predicate.isObject` alone would type its fields as `unknown`. */
export function isRecord(value: unknown): value is { [key: string]: JsonValue } {
  return Predicate.isObject(value);
}

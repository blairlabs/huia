import type { z } from "zod";

/** Adapts a Zod schema into a field/form validator returning the first issue message, or `undefined` when valid. */
export function schemaValidator<Value>(schema: z.ZodType<unknown, Value>) {
  return (value: Value) => schema.safeParse(value).error?.issues[0]?.message;
}

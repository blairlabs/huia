import type { z } from "zod";

export function schemaValidator<Value>(schema: z.ZodType<unknown, Value>) {
  return (value: Value) => schema.safeParse(value).error?.issues[0]?.message;
}

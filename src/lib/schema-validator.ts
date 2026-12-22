import type { z } from "zod";
import { shouldNeverHappen } from "@/shared/defects";

/** Adapts a Zod schema into a field/form validator returning the first issue message, or `undefined` when valid. */
export function schemaValidator<Value>(schema: z.ZodType<unknown, Value>) {
  return (value: Value) => schema.safeParse(value).error?.issues[0]?.message;
}

/**
 * Parses a form value that the form's `validators.onSubmit` already accepted with the same schema.
 *
 * @throws {Error} When the value no longer satisfies `schema`; the submit validator should have rejected it first, so this is a defect.
 */
export function parseValidated<Output, Input>(schema: z.ZodType<Output, Input>, value: Input) {
  const parsed = schema.safeParse(value);

  return parsed.success
    ? parsed.data
    : shouldNeverHappen("Submitted form value failed its validated schema");
}

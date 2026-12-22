import type { StandardSchemaV1 } from "effect/StandardSchema";
import { shouldNeverHappen } from "@/shared/defects";

function validateSync<Input, Output>(schema: StandardSchemaV1<Input, Output>, value: Input) {
  const result = schema["~standard"].validate(value);

  return result instanceof Promise
    ? shouldNeverHappen("Form schemas must validate synchronously")
    : result;
}

/**
 * Adapts a synchronous Standard Schema into a field/form validator returning the first issue message, or `undefined` when valid.
 *
 * @throws {Error} When `schema` validates asynchronously, which is a defect.
 */
export function schemaValidator<Value>(schema: StandardSchemaV1<Value, unknown>) {
  return (value: Value) => validateSync(schema, value).issues?.[0]?.message;
}

/**
 * Parses a form value that the form's `validators.onSubmit` already accepted with the same schema.
 *
 * @throws {Error} When the value no longer satisfies `schema`, or `schema` validates asynchronously; the submit validator should have rejected the value first, so both are defects.
 */
export function parseValidated<Output, Input>(
  schema: StandardSchemaV1<Input, Output>,
  value: Input,
): Output {
  const parsed = validateSync(schema, value);

  return parsed.issues
    ? shouldNeverHappen("Submitted form value failed its validated schema")
    : parsed.value;
}

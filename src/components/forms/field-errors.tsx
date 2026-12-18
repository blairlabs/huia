import { Field, FieldError } from "@/components/ui/field";

type FieldErrorValue = string | { message: string } | undefined;

function isTextError(value: NonNullable<FieldErrorValue>): value is string {
  return typeof value === "string";
}

function errorMessage(error: FieldErrorValue): string | null {
  if (!error) return null;

  return isTextError(error) ? error : error.message || null;
}

/** Render deduplicated validation error messages from a field error array, or `null` when no non-empty messages exist. */
export function FieldErrors({
  id,
  errors,
}: {
  id?: string;
  errors: ReadonlyArray<FieldErrorValue>;
}) {
  const messages = [...new Set(errors.map(errorMessage).filter((message) => message !== null))];

  if (messages.length === 0) return null;

  return (
    <FieldError match id={id}>
      {messages.map((message) => (
        <span key={message} className="block">
          {message}
        </span>
      ))}
    </FieldError>
  );
}

/** Render a standalone `role="alert"` field error message, or `null` when `message` is undefined or empty. */
export function InlineFieldError({ id, message }: { id?: string; message: string | undefined }) {
  if (!message) return null;

  return (
    <Field>
      <FieldError match id={id} role="alert">
        {message}
      </FieldError>
    </Field>
  );
}

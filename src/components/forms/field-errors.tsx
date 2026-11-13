import { FieldError } from "@/components/ui/field";

type FieldErrorValue = string | { message: string } | undefined;

function isTextError(value: NonNullable<FieldErrorValue>): value is string {
  return typeof value === "string";
}

function errorMessage(error: FieldErrorValue): string | null {
  if (!error) return null;

  return isTextError(error) ? error : error.message || null;
}

export function FieldErrors({ errors }: { errors: ReadonlyArray<FieldErrorValue> }) {
  const messages = [...new Set(errors.map(errorMessage).filter((message) => message !== null))];

  if (messages.length === 0) return null;

  return (
    <FieldError match>
      {messages.map((message) => (
        <span key={message} className="block">
          {message}
        </span>
      ))}
    </FieldError>
  );
}

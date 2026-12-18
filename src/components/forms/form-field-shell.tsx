import type * as React from "react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { FieldErrors } from "@/components/forms/field-errors";

type FieldErrorValue = React.ComponentProps<typeof FieldErrors>["errors"][number];

/** Common label, description, required indicator, and ID props shared by form field components. */
export type BaseFieldProps = {
  label: React.ReactNode;
  description?: React.ReactNode;
  required?: boolean;
  id?: string;
};

/** Layout wrapper rendering a `Field` with a label (or custom `inlineLabel`), control `children`, optional `description`, and validation `errors` when `isInvalid` is true. */
export function FieldShell({
  label,
  description,
  required,
  htmlFor,
  isInvalid,
  errors,
  inlineLabel,
  children,
}: BaseFieldProps & {
  htmlFor: string;
  isInvalid: boolean;
  errors: ReadonlyArray<FieldErrorValue>;
  inlineLabel?: React.ReactNode;
  children: React.ReactNode;
}) {
  const labelNode = (
    <FieldLabel htmlFor={htmlFor}>
      {label}
      {required ? " *" : ""}
    </FieldLabel>
  );

  return (
    <Field invalid={isInvalid}>
      {inlineLabel ?? labelNode}
      {children}
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {isInvalid ? <FieldErrors errors={errors} /> : null}
    </Field>
  );
}

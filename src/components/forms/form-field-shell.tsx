import type * as React from "react";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { FieldErrors } from "@/components/forms/field-errors";

type FieldErrorValue = React.ComponentProps<typeof FieldErrors>["errors"][number];

export type BaseFieldProps = {
  label: React.ReactNode;
  description?: React.ReactNode;
  required?: boolean;
  id?: string;
};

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

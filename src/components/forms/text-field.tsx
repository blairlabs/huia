import type * as React from "react";
import { useFieldState } from "@/components/forms/form-context";
import { FieldShell } from "@/components/forms/form-field-shell";
import type { BaseFieldProps } from "@/components/forms/form-field-shell";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";

type TextFieldProps = BaseFieldProps & { endAddon?: React.ReactNode } & Omit<
    React.ComponentProps<typeof Input>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

/** Renders a form text input bound to the active field context, with an optional inline-end addon. */
export function TextField({
  label,
  description,
  required,
  id,
  endAddon,
  ...props
}: TextFieldProps) {
  const { field, isInvalid } = useFieldState<string>();
  const fieldId = id ?? field.name;

  const control = (
    <Input
      id={fieldId}
      name={field.name}
      value={field.state.value ?? ""}
      onBlur={field.handleBlur}
      onChange={(e) => field.handleChange(e.target.value)}
      aria-invalid={isInvalid || undefined}
      {...props}
      unstyled={endAddon ? true : props.unstyled}
    />
  );

  return (
    <FieldShell
      label={label}
      description={description}
      required={required}
      htmlFor={fieldId}
      isInvalid={isInvalid}
      errors={field.state.meta.errors}
    >
      {endAddon ? (
        <InputGroup>
          {control}
          <InputGroupAddon align="inline-end">{endAddon}</InputGroupAddon>
        </InputGroup>
      ) : (
        control
      )}
    </FieldShell>
  );
}

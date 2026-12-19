import type * as React from "react";
import { useFieldState } from "@/components/forms/form-context";
import { FieldShell } from "@/components/forms/form-field-shell";
import type { BaseFieldProps } from "@/components/forms/form-field-shell";
import { FieldErrors } from "@/components/forms/field-errors";
import { DateTimePicker } from "@/components/date-picker";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "@/components/ui/number-field";
import { Switch } from "@/components/ui/switch";
import { Row, Stack } from "@/components/layout";
import { APP_LOCALE } from "@/shared/locale";
import { parseDecimal } from "@/shared/numeric-input";

type FieldErrorValue = React.ComponentProps<typeof FieldErrors>["errors"][number];

type NumberInputFieldProps = BaseFieldProps & {
  min?: number;
  max?: number;
  step?: number;
  format?: Intl.NumberFormatOptions;
  placeholder?: string;
  disabled?: boolean;
};

function numberFromInput(value: string): number | null {
  const parsed = parseDecimal(value);

  return parsed.ok ? parsed.value : null;
}

/** TanStack Form number input field bound to string field state via `parseDecimal`, rendering increment/decrement controls and validation errors. */
export function NumberInputField({
  label,
  description,
  required,
  id,
  placeholder,
  ...props
}: NumberInputFieldProps) {
  const { field, isInvalid } = useFieldState<string>();
  const fieldId = id ?? field.name;

  return (
    <FieldShell
      label={label}
      description={description}
      required={required}
      htmlFor={fieldId}
      isInvalid={isInvalid}
      errors={field.state.meta.errors}
    >
      <NumberField
        id={fieldId}
        name={field.name}
        locale={APP_LOCALE}
        value={numberFromInput(field.state.value ?? "")}
        onValueChange={(next) => field.handleChange(next === null ? "" : String(next))}
        {...props}
      >
        <NumberFieldGroup>
          <NumberFieldDecrement />
          <NumberFieldInput
            placeholder={placeholder}
            onBlur={field.handleBlur}
            aria-invalid={isInvalid || undefined}
          />
          <NumberFieldIncrement />
        </NumberFieldGroup>
      </NumberField>
    </FieldShell>
  );
}

type DateFieldProps = BaseFieldProps & { min?: string; disabled?: boolean };

/** TanStack Form date-and-time field wrapping `DateTimePicker` with `FieldShell` label, description, and validation error rendering. */
export function DateTimeField({ label, description, required, id, ...props }: DateFieldProps) {
  const { field, isInvalid } = useFieldState<string>();
  const fieldId = id ?? field.name;

  return (
    <FieldShell
      label={label}
      description={description}
      required={required}
      htmlFor={fieldId}
      isInvalid={isInvalid}
      errors={field.state.meta.errors}
    >
      <DateTimePicker
        id={fieldId}
        value={field.state.value ?? ""}
        onValueChange={(next) => field.handleChange(next)}
        onBlur={field.handleBlur}
        invalid={isInvalid}
        {...props}
      />
    </FieldShell>
  );
}

type SwitchFieldProps = BaseFieldProps &
  Omit<
    React.ComponentProps<typeof Switch>,
    "name" | "checked" | "onBlur" | "onCheckedChange" | "aria-invalid"
  > & {
    inline?: boolean;
  };

function InlineSwitchLayout({
  fieldId,
  label,
  description,
  required,
  isInvalid,
  errors,
  switchControl,
}: {
  fieldId: string;
  label: React.ReactNode;
  description?: React.ReactNode;
  required?: boolean;
  isInvalid: boolean;
  errors: ReadonlyArray<FieldErrorValue>;
  switchControl: React.ReactNode;
}) {
  return (
    <Field invalid={isInvalid}>
      <Row className="w-full justify-between">
        <Stack gap={0}>
          <FieldLabel htmlFor={fieldId}>
            {label}
            {required ? " *" : ""}
          </FieldLabel>
          {description ? <FieldDescription>{description}</FieldDescription> : null}
        </Stack>
        {switchControl}
      </Row>
      {isInvalid ? <FieldErrors errors={errors} /> : null}
    </Field>
  );
}

/** TanStack Form boolean switch field supporting either standard `FieldShell` stacking or a horizontal `inline` layout with label and description beside the switch. */
export function SwitchField({
  label,
  description,
  required,
  id,
  inline,
  ...props
}: SwitchFieldProps) {
  const { field, isInvalid } = useFieldState<boolean>();
  const fieldId = id ?? field.name;

  const switchControl = (
    <Switch
      id={fieldId}
      checked={field.state.value}
      onBlur={field.handleBlur}
      onCheckedChange={(checked) => field.handleChange(checked)}
      aria-invalid={isInvalid}
      {...props}
    />
  );

  if (inline) {
    return (
      <InlineSwitchLayout
        fieldId={fieldId}
        label={label}
        description={description}
        required={required}
        isInvalid={isInvalid}
        errors={field.state.meta.errors}
        switchControl={switchControl}
      />
    );
  }

  return (
    <FieldShell
      label={label}
      description={description}
      required={required}
      htmlFor={fieldId}
      isInvalid={isInvalid}
      errors={field.state.meta.errors}
    >
      {switchControl}
    </FieldShell>
  );
}

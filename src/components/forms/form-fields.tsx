import * as React from "react";
import { Predicate } from "effect";

import { useFieldState } from "@/components/forms/form-context";
import { FieldShell } from "@/components/forms/form-field-shell";
import type { BaseFieldProps } from "@/components/forms/form-field-shell";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectPopup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { IconText } from "@/components/icon-text";
import { PhoneInput } from "@/components/ui/phone-input";
import type { PhoneAnswerInput } from "@/shared/phone";

type FieldValue = string | boolean | null | PhoneAnswerInput;

type PhoneFieldProps = BaseFieldProps & { disabled?: boolean };

/** Form phone number input bound to the active `PhoneAnswerInput | null` field context. */
function PhoneField({ label, description, required, id, ...props }: PhoneFieldProps) {
  const { field, isInvalid } = useFieldState<PhoneAnswerInput | null>();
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
      <PhoneInput
        id={fieldId}
        name={field.name}
        value={field.state.value}
        invalid={isInvalid}
        onChange={(next) => field.handleChange(next)}
        onBlur={field.handleBlur}
        {...props}
      />
    </FieldShell>
  );
}

type TextareaFieldProps = BaseFieldProps &
  Omit<
    React.ComponentProps<typeof Textarea>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

/** Form multiline text area bound to the active field context. */
function TextareaField({ label, description, required, id, ...props }: TextareaFieldProps) {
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
      <Textarea
        id={fieldId}
        name={field.name}
        value={field.state.value ?? ""}
        onBlur={field.handleBlur}
        onChange={(e) => field.handleChange(e.target.value)}
        aria-invalid={isInvalid || undefined}
        {...props}
      />
    </FieldShell>
  );
}

type SelectFieldSelection = {
  value: string;
  onChange: (value: string) => void;
};

type SelectFieldProps = BaseFieldProps & {
  placeholder?: string;
  disabled?: boolean;
  options: Array<{ label: string; value: string }>;
  selection?: SelectFieldSelection;
};

/** Form select dropdown bound to the active field context or an explicit `selection` controller. */
function SelectField({
  label,
  description,
  required,
  id,
  placeholder = "Select…",
  disabled,
  options,
  selection,
}: SelectFieldProps) {
  const { field, isInvalid } = useFieldState<FieldValue>();
  const fieldId = id ?? field.name;
  const fallbackValue = Predicate.isString(field.state.value) ? field.state.value : "";
  const current = selection ? selection.value : fallbackValue;

  return (
    <FieldShell
      label={label}
      description={description}
      required={required}
      htmlFor={fieldId}
      isInvalid={isInvalid}
      errors={field.state.meta.errors}
    >
      <Select
        name={field.name}
        items={options}
        value={current || null}
        disabled={disabled}
        onValueChange={(value) => {
          if (selection) selection.onChange(value ?? "");
          else field.handleChange(value ?? "");
        }}
      >
        <SelectTrigger
          id={fieldId}
          className="w-full"
          onBlur={field.handleBlur}
          aria-invalid={isInvalid}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectPopup align="start">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </FieldShell>
  );
}

type CheckboxFieldProps = BaseFieldProps &
  Omit<
    React.ComponentProps<typeof Checkbox>,
    "name" | "checked" | "onBlur" | "onCheckedChange" | "aria-invalid"
  >;

/** Form checkbox bound to the active boolean field context with an inline label. */
function CheckboxField({ label, description, required, id, ...props }: CheckboxFieldProps) {
  const { field, isInvalid } = useFieldState<boolean>();
  const fieldId = id ?? field.name;

  return (
    <FieldShell
      label={label}
      description={description}
      required={required}
      htmlFor={fieldId}
      isInvalid={isInvalid}
      errors={field.state.meta.errors}
      inlineLabel={
        <FieldLabel className="font-normal">
          <IconText
            icon={
              <Checkbox
                id={fieldId}
                name={field.name}
                checked={field.state.value}
                onBlur={field.handleBlur}
                onCheckedChange={(checked) => field.handleChange(checked)}
                aria-invalid={isInvalid}
                {...props}
              />
            }
          >
            {label}
            {required ? " *" : ""}
          </IconText>
        </FieldLabel>
      }
    >
      {null}
    </FieldShell>
  );
}

export { CheckboxField, PhoneField, SelectField, TextareaField };

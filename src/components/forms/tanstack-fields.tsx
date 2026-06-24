import * as React from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

type FieldValue = string | boolean | null;

type FormFieldLike<TValue extends FieldValue> = {
  name: string;
  state: {
    value: TValue;
    meta: {
      isTouched: boolean;
      isValid: boolean;
      errors: unknown[];
    };
  };
  handleBlur: () => void;
  handleChange: (value: TValue) => void;
};

type BaseFieldProps<TValue extends FieldValue> = {
  field: FormFieldLike<TValue>;
  label: React.ReactNode;
  description?: React.ReactNode;
  required?: boolean;
};

type TextFormFieldProps<TValue extends FieldValue> = BaseFieldProps<TValue> &
  Omit<
    React.ComponentProps<typeof Input>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

function TextFormField<TValue extends FieldValue>({
  field,
  label,
  description,
  required,
  id,
  ...props
}: TextFormFieldProps<TValue>) {
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const fieldId = id ?? field.name;

  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel htmlFor={fieldId}>
        {label}
        {required ? " *" : ""}
      </FieldLabel>
      <Input
        id={fieldId}
        name={field.name}
        value={typeof field.state.value === "string" ? field.state.value : ""}
        onBlur={field.handleBlur}
        onChange={(e) => field.handleChange(e.target.value as TValue)}
        aria-invalid={isInvalid}
        {...props}
      />
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {isInvalid ? <FieldError errors={field.state.meta.errors} /> : null}
    </Field>
  );
}

type TextareaFormFieldProps<TValue extends FieldValue> = BaseFieldProps<TValue> &
  Omit<
    React.ComponentProps<typeof Textarea>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

function TextareaFormField<TValue extends FieldValue>({
  field,
  label,
  description,
  required,
  id,
  ...props
}: TextareaFormFieldProps<TValue>) {
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const fieldId = id ?? field.name;

  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel htmlFor={fieldId}>
        {label}
        {required ? " *" : ""}
      </FieldLabel>
      <Textarea
        id={fieldId}
        name={field.name}
        value={typeof field.state.value === "string" ? field.state.value : ""}
        onBlur={field.handleBlur}
        onChange={(e) => field.handleChange(e.target.value as TValue)}
        aria-invalid={isInvalid}
        {...props}
      />
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {isInvalid ? <FieldError errors={field.state.meta.errors} /> : null}
    </Field>
  );
}

type NativeSelectFormFieldProps<TValue extends FieldValue> = BaseFieldProps<TValue> &
  Omit<
    React.ComponentProps<typeof NativeSelect>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  > & {
    placeholder?: string;
    options: Array<{ label: React.ReactNode; value: string }>;
  };

function NativeSelectFormField<TValue extends FieldValue>({
  field,
  label,
  description,
  required,
  id,
  placeholder = "Select…",
  options,
  ...props
}: NativeSelectFormFieldProps<TValue>) {
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const fieldId = id ?? field.name;

  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel htmlFor={fieldId}>
        {label}
        {required ? " *" : ""}
      </FieldLabel>
      <NativeSelect
        id={fieldId}
        name={field.name}
        value={typeof field.state.value === "string" ? field.state.value : ""}
        onBlur={field.handleBlur}
        onChange={(e) => field.handleChange(e.target.value as TValue)}
        aria-invalid={isInvalid}
        {...props}
      >
        <NativeSelectOption value="" disabled>
          {placeholder}
        </NativeSelectOption>
        {options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {isInvalid ? <FieldError errors={field.state.meta.errors} /> : null}
    </Field>
  );
}

type CheckboxFormFieldProps<TValue extends FieldValue> = BaseFieldProps<TValue> &
  Omit<
    React.ComponentProps<typeof Checkbox>,
    "name" | "checked" | "onBlur" | "onCheckedChange" | "aria-invalid"
  >;

function CheckboxFormField<TValue extends FieldValue>({
  field,
  label,
  description,
  required,
  id,
  ...props
}: CheckboxFormFieldProps<TValue>) {
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const fieldId = id ?? field.name;

  return (
    <Field data-invalid={isInvalid}>
      <div className="flex items-center gap-2">
        <Checkbox
          id={fieldId}
          name={field.name}
          checked={Boolean(field.state.value)}
          onBlur={field.handleBlur}
          onCheckedChange={(checked) => field.handleChange(Boolean(checked) as TValue)}
          aria-invalid={isInvalid}
          {...props}
        />
        <FieldLabel htmlFor={fieldId} className="font-normal">
          {label}
          {required ? " *" : ""}
        </FieldLabel>
      </div>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {isInvalid ? <FieldError errors={field.state.meta.errors} /> : null}
    </Field>
  );
}

export { CheckboxFormField, NativeSelectFormField, TextareaFormField, TextFormField };

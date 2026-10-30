import * as React from "react";
import { getBy } from "@tanstack/react-form";

import { useFieldContext, useFormContext } from "@/components/forms/form-context";
import { BaseSubmitButton } from "@/components/forms/submit-button";
import { meetsDirtyRequirement } from "@/hooks/use-synced-form";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  type FieldErrorValue,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ColorPicker, type ColorPickerProps } from "@/components/ui/color-picker";
import { Row, Stack } from "@/components/layout";
import { Switch } from "@/components/ui/switch";
import { CountrySelect } from "@/components/country-select";

type FieldValue = string | boolean | null;

function isText(value: unknown): value is string {
  return typeof value === "string";
}

type BaseFieldProps = {
  label: React.ReactNode;
  description?: React.ReactNode;
  required?: boolean;
  id?: string;
};

function useFieldState<TValue extends FieldValue>() {
  const field = useFieldContext<TValue>();
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;

  return { field, isInvalid };
}

function FieldShell({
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
  errors: FieldErrorValue[];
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
    <Field data-invalid={isInvalid}>
      {inlineLabel ?? labelNode}
      {children}
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {isInvalid ? <FieldError errors={errors} /> : null}
    </Field>
  );
}

type TextFieldProps = BaseFieldProps &
  Omit<
    React.ComponentProps<typeof Input>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

function TextField({ label, description, required, id, ...props }: TextFieldProps) {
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
      <Input
        id={fieldId}
        name={field.name}
        value={field.state.value ?? ""}
        onBlur={field.handleBlur}
        onChange={(e) => field.handleChange(e.target.value)}
        aria-invalid={isInvalid}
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
        aria-invalid={isInvalid}
        {...props}
      />
    </FieldShell>
  );
}

function CountryField({ label, description, required, id }: BaseFieldProps) {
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
      <CountrySelect
        id={fieldId}
        value={field.state.value ?? ""}
        invalid={isInvalid}
        onBlur={field.handleBlur}
        onChange={(code) => field.handleChange(code)}
      />
    </FieldShell>
  );
}

type SelectFieldProps = BaseFieldProps & {
  placeholder?: string;
  disabled?: boolean;
  options: Array<{ label: string; value: string }>;
};

function SelectField({
  label,
  description,
  required,
  id,
  placeholder = "Select…",
  disabled,
  options,
}: SelectFieldProps) {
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
      <Select
        name={field.name}
        items={options}
        value={field.state.value || null}
        disabled={disabled}
        onValueChange={(value) => field.handleChange(value ?? "")}
      >
        <SelectTrigger
          id={fieldId}
          className="w-full"
          onBlur={field.handleBlur}
          aria-invalid={isInvalid}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent align="start">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldShell>
  );
}

type CheckboxFieldProps = BaseFieldProps &
  Omit<
    React.ComponentProps<typeof Checkbox>,
    "name" | "checked" | "onBlur" | "onCheckedChange" | "aria-invalid"
  >;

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
        <Row gap={2}>
          <Checkbox
            id={fieldId}
            name={field.name}
            checked={field.state.value}
            onBlur={field.handleBlur}
            onCheckedChange={(checked) => field.handleChange(checked)}
            aria-invalid={isInvalid}
            {...props}
          />
          <FieldLabel htmlFor={fieldId} className="font-normal">
            {label}
            {required ? " *" : ""}
          </FieldLabel>
        </Row>
      }
    >
      {null}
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
  errors: FieldErrorValue[];
  switchControl: React.ReactNode;
}) {
  return (
    <Field data-invalid={isInvalid}>
      <Row className="justify-between">
        <Stack gap={0}>
          <FieldLabel htmlFor={fieldId}>
            {label}
            {required ? " *" : ""}
          </FieldLabel>
          {description ? <FieldDescription>{description}</FieldDescription> : null}
        </Stack>
        {switchControl}
      </Row>
      {isInvalid ? <FieldError errors={errors} /> : null}
    </Field>
  );
}

function SwitchField({ label, description, required, id, inline, ...props }: SwitchFieldProps) {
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

type ColorPickerFieldProps = BaseFieldProps &
  Omit<ColorPickerProps, "value" | "onChange" | "onBlur">;

function ColorPickerField({ label, description, required, id, ...props }: ColorPickerFieldProps) {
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
      <ColorPicker
        id={fieldId}
        value={field.state.value ?? ""}
        onBlur={field.handleBlur}
        onChange={(next) => field.handleChange(next)}
        {...props}
      />
    </FieldShell>
  );
}

type SubmitButtonProps = Omit<
  React.ComponentProps<typeof BaseSubmitButton>,
  "disabled" | "pending"
> & {
  pendingLabel?: React.ReactNode;
  requireDirty?: boolean;
  requireNonEmpty?: string[];
};

function SubmitButton({
  children,
  pendingLabel,
  requireDirty = false,
  requireNonEmpty,
  ...props
}: SubmitButtonProps) {
  const form = useFormContext();

  return (
    <form.Subscribe
      selector={(state) => ({
        canSubmit: state.canSubmit,
        dirtyRequirementMet: meetsDirtyRequirement(state, requireDirty),
        isSubmitting: state.isSubmitting,
        values: state.values,
      })}
    >
      {({ canSubmit, dirtyRequirementMet, isSubmitting, values }) => {
        const missing = (requireNonEmpty ?? []).some((path) => {
          const value = getBy(values, path);

          return !isText(value) || value.trim() === "";
        });

        return (
          <BaseSubmitButton
            pending={isSubmitting}
            disabled={!canSubmit || missing || !dirtyRequirementMet}
            pendingLabel={pendingLabel}
            {...props}
          >
            {children}
          </BaseSubmitButton>
        );
      }}
    </form.Subscribe>
  );
}

export {
  CheckboxField,
  ColorPickerField,
  CountryField,
  SelectField,
  SubmitButton,
  SwitchField,
  TextareaField,
  TextField,
};

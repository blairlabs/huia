import * as React from "react";
import { getBy } from "@tanstack/react-form";

import { useFieldContext, useFormContext } from "@/components/forms/form-context";
import { BaseSubmitButton } from "@/components/forms/submit-button";
import { meetsDirtyRequirement } from "@/hooks/use-synced-form";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { FieldErrors } from "@/components/forms/field-errors";
import { DateTimePicker } from "@/components/date-picker";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { APP_LOCALE } from "@/shared/locale";
import { parseDecimal } from "@/shared/numeric-input";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "@/components/ui/number-field";
import {
  Select,
  SelectPopup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ColorPicker, type ColorPickerProps } from "@/components/ui/color-picker";
import { Row, Stack } from "@/components/layout";
import { IconText } from "@/components/icon-text";
import { Switch } from "@/components/ui/switch";
import { PhoneInput } from "@/components/ui/phone-input";
import type { PhoneAnswerInput } from "@/shared/phone";

type FieldValue = string | boolean | null | PhoneAnswerInput;

type FieldErrorValue = React.ComponentProps<typeof FieldErrors>["errors"][number];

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

type TextFieldProps = BaseFieldProps & { endAddon?: React.ReactNode } & Omit<
    React.ComponentProps<typeof Input>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

function TextField({ label, description, required, id, endAddon, ...props }: TextFieldProps) {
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

type PhoneFieldProps = BaseFieldProps & { disabled?: boolean };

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
        value={field.state.value}
        invalid={isInvalid}
        onChange={(next) => field.handleChange(next)}
        onBlur={field.handleBlur}
        {...props}
      />
    </FieldShell>
  );
}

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

function NumberInputField({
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

function DateTimeField({ label, description, required, id, ...props }: DateFieldProps) {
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

type TextareaFieldProps = BaseFieldProps & { endAddon?: React.ReactNode } & Omit<
    React.ComponentProps<typeof Textarea>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

function TextareaField({
  label,
  description,
  required,
  id,
  endAddon,
  ...props
}: TextareaFieldProps) {
  const { field, isInvalid } = useFieldState<string>();
  const fieldId = id ?? field.name;

  const control = (
    <Textarea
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
          <InputGroupAddon align="block-end" className="justify-end">
            {endAddon}
          </InputGroupAddon>
        </InputGroup>
      ) : (
        control
      )}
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
  const fallbackValue = isText(field.state.value) ? field.state.value : "";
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
  pendingLabel?: string;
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
          const value: unknown = getBy(values, path);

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
  DateTimeField,
  NumberInputField,
  PhoneField,
  SelectField,
  SubmitButton,
  SwitchField,
  TextareaField,
  TextField,
};

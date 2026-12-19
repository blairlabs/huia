import * as React from "react";
import { getBy } from "@tanstack/react-form";

import { useFieldState, useFormContext } from "@/components/forms/form-context";
import { BaseSubmitButton } from "@/components/forms/submit-button";
import { FieldShell } from "@/components/forms/form-field-shell";
import type { BaseFieldProps } from "@/components/forms/form-field-shell";
import { meetsDirtyRequirement } from "@/hooks/use-synced-form";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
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

function isText(value: unknown): value is string {
  return typeof value === "string";
}

type TextFieldProps = BaseFieldProps & { endAddon?: React.ReactNode } & Omit<
    React.ComponentProps<typeof Input>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

/** Form text input bound to the active field context, with an optional inline-end addon. */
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
        value={field.state.value}
        invalid={isInvalid}
        onChange={(next) => field.handleChange(next)}
        onBlur={field.handleBlur}
        {...props}
      />
    </FieldShell>
  );
}

type TextareaFieldProps = BaseFieldProps & { endAddon?: React.ReactNode } & Omit<
    React.ComponentProps<typeof Textarea>,
    "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
  >;

/** Form multiline text area bound to the active field context, with an optional block-end addon. */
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

type SubmitButtonProps = Omit<
  React.ComponentProps<typeof BaseSubmitButton>,
  "disabled" | "pending"
> & {
  pendingLabel?: string;
  requireDirty?: boolean;
  requireNonEmpty?: string[];
};

/**
 * Form submit button that subscribes to form state and disables while invalid, submitting,
 * missing required non-empty string paths, or pristine when `requireDirty` is true.
 */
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

export { CheckboxField, PhoneField, SelectField, SubmitButton, TextareaField, TextField };

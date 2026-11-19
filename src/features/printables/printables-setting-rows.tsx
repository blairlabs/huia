import type { ReactNode } from "react";
import { InlineFieldError } from "@/components/forms/field-errors";
import { Stack } from "@/components/layout";
import { SettingsRow } from "@/components/settings/settings-layout";
import { Switch } from "@/components/ui/switch";
import { UnitInput, type UnitInputUnit } from "@/features/printables/unit-input";
import type {
  BadgeConfigFieldPath,
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";

export function UnitSettingRow({
  label,
  description,
  path,
  id,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
  fieldIssue,
  hasIssue,
}: {
  label: string;
  description?: ReactNode;
  path: string;
  id: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: UnitInputUnit;
  onChange: (value: number) => void;
} & PrintablesValidationProps) {
  const errorId = `${id}-error`;
  const message = fieldIssue(path);

  return (
    <SettingsRow label={label} description={description} htmlFor={id} control="narrow">
      <Stack gap={2}>
        <UnitInput
          id={id}
          min={min}
          max={max}
          step={step}
          unit={unit}
          value={value}
          invalid={hasIssue(path)}
          ariaDescribedBy={message ? errorId : undefined}
          onChange={onChange}
        />
        <InlineFieldError id={errorId} message={message} />
      </Stack>
    </SettingsRow>
  );
}

export function SwitchSettingRow({
  label,
  description,
  name,
  id,
  form,
}: {
  label: ReactNode;
  description?: ReactNode;
  name: BadgeConfigFieldPath;
  id: string;
  form: PrintablesFormApi;
}) {
  return (
    <SettingsRow label={label} description={description} htmlFor={id} control="compact">
      <form.AppField name={name}>
        {(field) => (
          <Switch
            id={id}
            checked={Boolean(field.state.value)}
            onBlur={field.handleBlur}
            onCheckedChange={(checked) => field.handleChange(checked)}
          />
        )}
      </form.AppField>
    </SettingsRow>
  );
}

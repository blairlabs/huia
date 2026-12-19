import type { ReactNode } from "react";
import { InlineFieldError } from "@/components/forms/field-errors";
import { Stack } from "@/components/layout";
import { SettingsRow } from "@/components/settings/settings-layout";
import { Switch } from "@/components/ui/switch";
import { UnitInput } from "@/features/badges/unit-input";
import type { UnitInputUnit } from "@/features/badges/unit-input";
import type {
  BadgeConfigFieldPath,
  BadgesFormApi,
  BadgesValidationProps,
} from "@/features/badges/badges-form-props";

/**
 * Settings row wrapping a unit input with its label, invalid state, and inline
 * validation message.
 */
export function UnitSettingRow({
  label,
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
  path: string;
  id: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: UnitInputUnit;
  onChange: (value: number) => void;
} & BadgesValidationProps) {
  const errorId = `${id}-error`;
  const message = fieldIssue(path);

  return (
    <SettingsRow label={label} htmlFor={id} control="narrow">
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

/**
 * Settings row binding a switch to a boolean badge config field.
 */
export function SwitchSettingRow({
  label,
  name,
  id,
  form,
}: {
  label: ReactNode;
  name: BadgeConfigFieldPath;
  id: string;
  form: BadgesFormApi;
}) {
  return (
    <SettingsRow label={label} htmlFor={id} control="compact">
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

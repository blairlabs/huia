import { Card, CardAction, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Stack } from "@/components/layout";
import { DEFAULT_LINE_TEXT_COLOR } from "@/features/printables/badge-layout";
import { ColorPicker, colorPickerSwatchValue } from "@/components/ui/color-picker";
import { HEX_COLOR } from "@/shared/color";
import { InlineFieldError } from "@/components/forms/field-errors";
import { isBadgeAccentColorSource, type BadgeConfig } from "@/features/printables/printable-types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";

const ACCENT_SOURCE_OPTIONS = [
  { label: "Organisation colour", value: "organization" },
  { label: "Custom colour", value: "custom" },
] as const;

function seedCustomAccentOverride(
  config: BadgeConfig,
  form: PrintablesFormApi,
  orgAccentColor: string,
) {
  const override = config.accentColorOverride;

  if (override !== undefined && HEX_COLOR.test(override)) return;

  form.setFieldValue(
    "accentColorOverride",
    colorPickerSwatchValue(config.accentColorOverride ?? orgAccentColor, DEFAULT_LINE_TEXT_COLOR),
  );
}

function setAccentColorSource(
  source: BadgeConfig["accentColorSource"],
  config: BadgeConfig,
  form: PrintablesFormApi,
  orgAccentColor: string,
) {
  form.setFieldValue("accentColorSource", source);

  if (source === "custom") seedCustomAccentOverride(config, form, orgAccentColor);
}

function AccentColorSourceSelect({
  config,
  form,
  orgAccentColor,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  orgAccentColor: string;
}) {
  return (
    <Stack gap={2}>
      <Label htmlFor="accent-colour-source">Accent colour</Label>
      <Select
        items={ACCENT_SOURCE_OPTIONS}
        value={config.accentColorSource}
        onValueChange={(value) => {
          if (isBadgeAccentColorSource(value)) {
            setAccentColorSource(value, config, form, orgAccentColor);
          }
        }}
      >
        <SelectTrigger id="accent-colour-source" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectPopup align="start">
          {ACCENT_SOURCE_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </Stack>
  );
}

function AccentCustomColorPicker({
  config,
  form,
  orgAccentColor,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  orgAccentColor: string;
}) {
  if (config.accentColorSource !== "custom") {
    return null;
  }

  return (
    <Stack gap={2}>
      <Label htmlFor="accent-colour">Colour</Label>
      <ColorPicker
        id="accent-colour"
        value={config.accentColorOverride ?? orgAccentColor}
        fallbackColor={colorPickerSwatchValue(orgAccentColor, DEFAULT_LINE_TEXT_COLOR)}
        onChange={(next) => form.setFieldValue("accentColorOverride", next)}
        swatchAriaLabel="Custom accent colour"
        hexAriaLabel="Custom accent colour hex code"
      />
    </Stack>
  );
}

export function AccentCard({
  config,
  form,
  orgAccentColor,
  fieldIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  orgAccentColor: string;
} & PrintablesValidationProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Accent colour</CardTitle>
        <CardAction>
          <form.AppField name="accentEnabled">
            {(field) => (
              <Switch
                id="accent-enabled"
                aria-label="Accent colour"
                checked={Boolean(field.state.value)}
                onBlur={field.handleBlur}
                onCheckedChange={(checked) => field.handleChange(checked)}
              />
            )}
          </form.AppField>
        </CardAction>
      </CardHeader>
      {config.accentEnabled ? (
        <CardPanel>
          <Stack gap={4}>
            <AccentColorSourceSelect config={config} form={form} orgAccentColor={orgAccentColor} />
            <AccentCustomColorPicker config={config} form={form} orgAccentColor={orgAccentColor} />
            <InlineFieldError message={fieldIssue("accentColorOverride")} />
          </Stack>
        </CardPanel>
      ) : null}
    </Card>
  );
}

import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Stack } from "@/components/layout";
import { DEFAULT_LINE_TEXT_COLOR } from "@/components/dashboard/printables/badge-layout";
import { ColorPicker, colorPickerSwatchValue } from "@/components/ui/color-picker";
import { HEX_COLOR } from "@/lib/color";
import { FieldError, UnitField } from "@/components/dashboard/printables/unit-field";
import {
  MAX_ACCENT_HEIGHT_MM,
  MIN_ACCENT_HEIGHT_MM,
} from "@/components/dashboard/printables/types";
import type { BadgeConfig } from "@/components/dashboard/printables/types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/components/dashboard/printables/printables-form-props";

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
        value={config.accentColorSource}
        onValueChange={(value) =>
          setAccentColorSource(
            value as BadgeConfig["accentColorSource"],
            config,
            form,
            orgAccentColor,
          )
        }
      >
        <SelectTrigger id="accent-colour-source" className="w-full">
          <span data-slot="select-value">
            {config.accentColorSource === "organization" ? "Organisation colour" : "Custom colour"}
          </span>
        </SelectTrigger>
        <SelectContent align="start">
          <SelectItem value="organization">Organisation colour</SelectItem>
          <SelectItem value="custom">Custom colour</SelectItem>
        </SelectContent>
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
  hasIssue,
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
                onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
              />
            )}
          </form.AppField>
        </CardAction>
      </CardHeader>
      {config.accentEnabled ? (
        <CardContent>
          <Stack gap={4}>
            <AccentColorSourceSelect config={config} form={form} orgAccentColor={orgAccentColor} />
            <AccentCustomColorPicker config={config} form={form} orgAccentColor={orgAccentColor} />

            <UnitField
              label="Accent height"
              path="accentHeightMm"
              id="accent-height"
              unit="mm"
              min={MIN_ACCENT_HEIGHT_MM}
              max={MAX_ACCENT_HEIGHT_MM}
              step={0.5}
              value={config.accentHeightMm}
              hideError
              onChange={(value) => form.setFieldValue("accentHeightMm", value)}
              fieldIssue={fieldIssue}
              hasIssue={hasIssue}
            />
            <FieldError message={fieldIssue("accentColorOverride")} />
            <FieldError message={fieldIssue("accentHeightMm")} />
          </Stack>
        </CardContent>
      ) : null}
    </Card>
  );
}

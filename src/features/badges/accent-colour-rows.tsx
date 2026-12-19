import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SettingsRow } from "@/components/settings/settings-layout";
import { DEFAULT_LINE_TEXT_COLOR } from "@/features/badges/badge-layout";
import { ColorPicker, colorPickerSwatchValue } from "@/components/ui/color-picker";
import { HEX_COLOR } from "@/shared/color";
import { InlineFieldError } from "@/components/forms/field-errors";
import { Stack } from "@/components/layout";
import { SwitchSettingRow } from "@/features/badges/badges-setting-rows";
import { isBadgeAccentColorSource } from "@/features/badges/badge-types";
import type { BadgeConfig } from "@/features/badges/badge-types";
import type { BadgesFormApi, BadgesValidationProps } from "@/features/badges/badges-form-props";

const ACCENT_SOURCE_OPTIONS = [
  { label: "Organisation colour", value: "organization" },
  { label: "Custom colour", value: "custom" },
] as const;

function seedCustomAccentOverride(
  config: BadgeConfig,
  form: BadgesFormApi,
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
  form: BadgesFormApi,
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
  form: BadgesFormApi;
  orgAccentColor: string;
}) {
  return (
    <SettingsRow label="Colour" htmlFor="accent-colour-source" control="narrow">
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
    </SettingsRow>
  );
}

function AccentCustomColorPicker({
  config,
  form,
  orgAccentColor,
  issue,
}: {
  config: BadgeConfig;
  form: BadgesFormApi;
  orgAccentColor: string;
  issue: string | undefined;
}) {
  if (config.accentColorSource !== "custom") {
    return null;
  }

  return (
    <SettingsRow label="Custom colour" htmlFor="accent-colour" control="narrow">
      <Stack gap={2}>
        <ColorPicker
          id="accent-colour"
          value={config.accentColorOverride ?? orgAccentColor}
          fallbackColor={colorPickerSwatchValue(orgAccentColor, DEFAULT_LINE_TEXT_COLOR)}
          onChange={(next) => form.setFieldValue("accentColorOverride", next)}
          swatchAriaLabel="Custom accent colour"
          hexAriaLabel="Custom accent colour hex code"
        />
        <InlineFieldError message={issue} />
      </Stack>
    </SettingsRow>
  );
}

/**
 * Renders the badge accent colour toggle, source selector, and custom colour picker, falling back to the Organisation accent colour when seeding a custom override.
 */
export function AccentColourRows({
  config,
  form,
  orgAccentColor,
  fieldIssue,
}: {
  config: BadgeConfig;
  form: BadgesFormApi;
  orgAccentColor: string;
} & Pick<BadgesValidationProps, "fieldIssue">) {
  return (
    <>
      <SwitchSettingRow
        label="Accent colour"
        name="accentEnabled"
        id="accent-enabled"
        form={form}
      />
      {config.accentEnabled ? (
        <>
          <AccentColorSourceSelect config={config} form={form} orgAccentColor={orgAccentColor} />
          <AccentCustomColorPicker
            config={config}
            form={form}
            orgAccentColor={orgAccentColor}
            issue={fieldIssue("accentColorOverride")}
          />
        </>
      ) : null}
    </>
  );
}

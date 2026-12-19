import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-layout";
import {
  BADGE_MIN_MM,
  MAX_LINE_GAP_MM,
  MIN_LINE_GAP_MM,
  badgeSideLimitsMm,
  isBadgeSizeValid,
} from "@/features/badges/badge-types";
import type { BadgeConfig } from "@/features/badges/badge-types";
import type { BadgesFormApi, BadgesValidationProps } from "@/features/badges/badges-form-props";
import { UnitSettingRow } from "@/features/badges/badges-setting-rows";
import { sheetGrid } from "@/shared/badge-geometry";

const PAPER_SIZE_OPTIONS = [
  { label: "A4", value: "a4" },
  { label: "A3", value: "a3" },
] as const;

function badgesPerSheetLabel(config: BadgeConfig): string | null {
  if (!isBadgeSizeValid(config)) return null;

  const { perSheet, orientation } = sheetGrid(config);
  const badges = perSheet === 1 ? "1 badge" : `${perSheet} badges`;

  return `${badges} per ${orientation} sheet`;
}

/**
 * Renders the badge layout settings for paper size, badge dimensions in millimetres, and line gap bound to the customizer form.
 */
export function BadgeLayoutSection({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: BadgesFormApi;
} & BadgesValidationProps) {
  const { badge } = config;
  const { longMm } = badgeSideLimitsMm(config.paperSize);
  const validation = { fieldIssue, hasIssue };

  return (
    <SettingsSection title="Layout" description={badgesPerSheetLabel(config)}>
      <SettingsGroup>
        <SettingsRow label="Paper size" htmlFor="paper-size" control="narrow">
          <Select
            items={PAPER_SIZE_OPTIONS}
            value={config.paperSize}
            onValueChange={(value) => form.setFieldValue("paperSize", value)}
          >
            <SelectTrigger id="paper-size" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup align="start">
              {PAPER_SIZE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </SettingsRow>
        <UnitSettingRow
          label="Badge width"
          path="badge.widthMm"
          id="badge-width"
          unit="mm"
          min={BADGE_MIN_MM}
          max={longMm}
          value={badge.widthMm}
          onChange={(value) => form.setFieldValue("badge.widthMm", value)}
          {...validation}
        />
        <UnitSettingRow
          label="Badge height"
          path="badge.heightMm"
          id="badge-height"
          unit="mm"
          min={BADGE_MIN_MM}
          max={longMm}
          value={badge.heightMm}
          onChange={(value) => form.setFieldValue("badge.heightMm", value)}
          {...validation}
        />
        <UnitSettingRow
          label="Line gap"
          path="lineGapMm"
          id="line-gap"
          unit="mm"
          min={MIN_LINE_GAP_MM}
          max={MAX_LINE_GAP_MM}
          step={0.1}
          value={config.lineGapMm}
          onChange={(value) => form.setFieldValue("lineGapMm", value)}
          {...validation}
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

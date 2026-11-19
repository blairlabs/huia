import { RectangleHorizontalIcon, RectangleVerticalIcon } from "lucide-react";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SegmentedChoice } from "@/components/forms/segmented-choice";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-layout";
import {
  BADGE_MIN_MM,
  MAX_LINE_GAP_MM,
  MIN_LINE_GAP_MM,
  badgeSideLimitsMm,
  isBadgeSizeValid,
  type BadgeConfig,
} from "@/features/printables/printable-types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";
import { UnitSettingRow } from "@/features/printables/printables-setting-rows";
import { sheetGrid } from "@/shared/badge-geometry";

const PAPER_SIZE_OPTIONS = [
  { label: "A4", value: "a4" },
  { label: "A3", value: "a3" },
] as const;

type BadgeOrientation = "portrait" | "landscape";

const ORIENTATION_OPTIONS = [
  {
    value: "portrait",
    label: "Portrait",
    content: (
      <>
        <RectangleVerticalIcon />
        Portrait
      </>
    ),
  },
  {
    value: "landscape",
    label: "Landscape",
    content: (
      <>
        <RectangleHorizontalIcon />
        Landscape
      </>
    ),
  },
] as const satisfies ReadonlyArray<{ value: BadgeOrientation; label: string; content: unknown }>;

function badgesPerSheetLabel(config: BadgeConfig): string | null {
  if (!isBadgeSizeValid(config)) return null;

  const { perSheet, orientation } = sheetGrid(config);
  const badges = perSheet === 1 ? "1 badge" : `${perSheet} badges`;

  return `${badges} per ${orientation} sheet`;
}

export function BadgeLayoutSection({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  const { badge } = config;
  const orientation: BadgeOrientation = badge.widthMm >= badge.heightMm ? "landscape" : "portrait";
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
        <SettingsRow label={<span id="badge-orientation">Orientation</span>} control="compact">
          <SegmentedChoice
            aria-labelledby="badge-orientation"
            size="sm"
            value={orientation}
            options={ORIENTATION_OPTIONS}
            onValueChange={(next) => {
              if (next === orientation) return;
              form.setFieldValue("badge.widthMm", badge.heightMm);
              form.setFieldValue("badge.heightMm", badge.widthMm);
            }}
          />
        </SettingsRow>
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

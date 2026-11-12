import { HugeiconsIcon } from "@hugeicons/react";
import {
  OrientationImageLandscapeToPotraitIcon,
  OrientationImagePotraitToLandscapeIcon,
} from "@hugeicons/core-free-icons";
import { Card, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Row, Stack } from "@/components/layout";
import { FieldError, UnitField } from "@/features/printables/unit-field";
import {
  MAX_SHEET_BADGE_GAP_MM,
  MAX_SHEET_MARGIN_MM,
  MIN_SHEET_BADGE_GAP_MM,
  MIN_SHEET_MARGIN_MM,
} from "@/features/printables/printable-types";
import type { BadgeConfig } from "@/features/printables/printable-types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";

const PAPER_SIZE_OPTIONS = [
  { label: "A4", value: "a4" },
  { label: "A3", value: "a3" },
] as const;

export function SheetSettingsCard({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sheet</CardTitle>
      </CardHeader>
      <CardPanel>
        <Stack gap={4}>
          <Stack gap={2}>
            <Label htmlFor="paper-size">Size</Label>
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
          </Stack>

          <Stack gap={2}>
            <Label htmlFor="sheet-orientation">Orientation</Label>
            <Select
              value={config.sheetOrientation}
              onValueChange={(value) => form.setFieldValue("sheetOrientation", value)}
            >
              <SelectTrigger id="sheet-orientation" className="w-full">
                <SelectValue className="flex items-center gap-2">
                  {() => (
                    <>
                      <HugeiconsIcon
                        icon={
                          config.sheetOrientation === "portrait"
                            ? OrientationImagePotraitToLandscapeIcon
                            : OrientationImageLandscapeToPotraitIcon
                        }
                        size={16}
                      />
                      {config.sheetOrientation === "portrait" ? "Portrait" : "Landscape"}
                    </>
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="start">
                <SelectItem value="portrait">
                  <HugeiconsIcon icon={OrientationImagePotraitToLandscapeIcon} size={16} />
                  Portrait
                </SelectItem>
                <SelectItem value="landscape">
                  <HugeiconsIcon icon={OrientationImageLandscapeToPotraitIcon} size={16} />
                  Landscape
                </SelectItem>
              </SelectPopup>
            </Select>
          </Stack>

          <UnitField
            label="Margin"
            path="sheetMarginMm"
            id="sheet-margin"
            unit="mm"
            min={MIN_SHEET_MARGIN_MM}
            max={MAX_SHEET_MARGIN_MM}
            step={0.5}
            value={config.sheetMarginMm}
            hideError
            onChange={(value) => form.setFieldValue("sheetMarginMm", value)}
            fieldIssue={fieldIssue}
            hasIssue={hasIssue}
          />

          <Row gap={4}>
            <UnitField
              label="Horizontal gap"
              path="sheetBadgeGapXMm"
              id="sheet-badge-gap-x"
              className="flex-1"
              unit="mm"
              min={MIN_SHEET_BADGE_GAP_MM}
              max={MAX_SHEET_BADGE_GAP_MM}
              step={0.5}
              value={config.sheetBadgeGapXMm}
              hideError
              onChange={(value) => form.setFieldValue("sheetBadgeGapXMm", value)}
              fieldIssue={fieldIssue}
              hasIssue={hasIssue}
            />
            <UnitField
              label="Vertical gap"
              path="sheetBadgeGapYMm"
              id="sheet-badge-gap-y"
              className="flex-1"
              unit="mm"
              min={MIN_SHEET_BADGE_GAP_MM}
              max={MAX_SHEET_BADGE_GAP_MM}
              step={0.5}
              value={config.sheetBadgeGapYMm}
              hideError
              onChange={(value) => form.setFieldValue("sheetBadgeGapYMm", value)}
              fieldIssue={fieldIssue}
              hasIssue={hasIssue}
            />
          </Row>
          <FieldError message={fieldIssue("sheetMarginMm")} />
          <FieldError message={fieldIssue("sheetBadgeGapXMm")} />
          <FieldError message={fieldIssue("sheetBadgeGapYMm")} />
        </Stack>
      </CardPanel>
    </Card>
  );
}

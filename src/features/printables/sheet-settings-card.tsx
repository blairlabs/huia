import { HugeiconsIcon } from "@hugeicons/react";
import {
  OrientationImageLandscapeToPotraitIcon,
  OrientationImagePotraitToLandscapeIcon,
} from "@hugeicons/core-free-icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Row, Stack } from "@/components/layout";
import { FieldError, UnitField } from "@/features/printables/unit-field";
import {
  MAX_SHEET_BADGE_GAP_MM,
  MAX_SHEET_MARGIN_MM,
  MIN_SHEET_BADGE_GAP_MM,
  MIN_SHEET_MARGIN_MM,
} from "@/features/printables/printable-types";
import type { BadgeConfig } from "@/features/printables/printable-types";
import { sheetDimensionsMm } from "@/shared/badge-geometry";
import { formatMillimetres } from "@/lib/format";
import { printableKindPreset, type PrintableKindPreset } from "@/shared/printable-kinds";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";

export function presetSheetSummary(preset: PrintableKindPreset): string {
  const paper = preset.paperSize.toUpperCase();
  const orientation = preset.sheetOrientation === "portrait" ? "portrait" : "landscape";

  if (!preset.folded) return `One per ${paper} ${orientation} sheet.`;

  return `One per ${paper} ${orientation} sheet, folded in half across the middle.`;
}

function PresetSheetCard({ preset }: { preset: PrintableKindPreset }) {
  const sheet = sheetDimensionsMm(preset.paperSize, preset.sheetOrientation);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sheet</CardTitle>
        <CardDescription>{presetSheetSummary(preset)}</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Sheet</dt>
          <dd className="tabular-nums">
            {formatMillimetres(sheet.width)} × {formatMillimetres(sheet.height)}
          </dd>
          <dt className="text-muted-foreground">{preset.folded ? "Each side" : "Size"}</dt>
          <dd className="tabular-nums">
            {formatMillimetres(preset.faceWidthMm)} × {formatMillimetres(preset.faceHeightMm)}
          </dd>
          {preset.folded ? (
            <>
              <dt className="text-muted-foreground">Fold</dt>
              <dd className="tabular-nums">
                {formatMillimetres(preset.faceHeightMm)} from the top
              </dd>
              <dt className="text-muted-foreground">Back</dt>
              <dd>The top half prints upside down so both sides read upright.</dd>
            </>
          ) : null}
        </dl>
      </CardContent>
    </Card>
  );
}

export function SheetSettingsCard({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  const preset = printableKindPreset(config.kind);

  if (preset) return <PresetSheetCard preset={preset} />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sheet</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Stack gap={2}>
            <Label htmlFor="paper-size">Size</Label>
            <Select
              value={config.paperSize}
              onValueChange={(value) => form.setFieldValue("paperSize", value)}
            >
              <SelectTrigger id="paper-size" className="w-full">
                <span data-slot="select-value">{config.paperSize.toUpperCase()}</span>
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="a4">A4</SelectItem>
                <SelectItem value="a3">A3</SelectItem>
              </SelectContent>
            </Select>
          </Stack>

          <Stack gap={2}>
            <Label htmlFor="sheet-orientation">Orientation</Label>
            <Select
              value={config.sheetOrientation}
              onValueChange={(value) => form.setFieldValue("sheetOrientation", value)}
            >
              <SelectTrigger id="sheet-orientation" className="w-full">
                <span data-slot="select-value">
                  <HugeiconsIcon
                    icon={
                      config.sheetOrientation === "portrait"
                        ? OrientationImagePotraitToLandscapeIcon
                        : OrientationImageLandscapeToPotraitIcon
                    }
                    size={16}
                  />
                  {config.sheetOrientation === "portrait" ? "Portrait" : "Landscape"}
                </span>
              </SelectTrigger>
              <SelectContent align="start">
                <SelectItem value="portrait">
                  <HugeiconsIcon icon={OrientationImagePotraitToLandscapeIcon} size={16} />
                  Portrait
                </SelectItem>
                <SelectItem value="landscape">
                  <HugeiconsIcon icon={OrientationImageLandscapeToPotraitIcon} size={16} />
                  Landscape
                </SelectItem>
              </SelectContent>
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
      </CardContent>
    </Card>
  );
}

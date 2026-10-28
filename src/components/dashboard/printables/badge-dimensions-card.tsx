import { HugeiconsIcon } from "@hugeicons/react";
import {
  OrientationImageLandscapeToPotraitIcon,
  OrientationImagePotraitToLandscapeIcon,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { FieldError, UnitField } from "@/components/dashboard/printables/unit-field";
import {
  BADGE_MIN_MM,
  MAX_CONTENT_PADDING_MM,
  MIN_BADGE_CORNER_RADIUS_MM,
  MIN_CONTENT_PADDING_MM,
  maxBadgeCornerRadiusMm,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
} from "@/components/dashboard/printables/types";
import type { BadgeConfig } from "@/components/dashboard/printables/types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/components/dashboard/printables/printables-form-props";
import { UnitInput } from "@/components/dashboard/printables/unit-input";

export function BadgeDimensionsCard({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  const { badge } = config;
  const isLandscape = badge.widthMm >= badge.heightMm;
  const maxWidth = maxBadgeWidthMm(config.paperSize, config.sheetOrientation, config.sheetMarginMm);

  const maxHeight = maxBadgeHeightMm(
    config.paperSize,
    config.sheetOrientation,
    config.sheetMarginMm,
  );

  const badgeCornerRadiusMax = maxBadgeCornerRadiusMm(badge.widthMm, badge.heightMm);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Badge</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Stack gap={2}>
            <Row gap={4} className="items-end">
              <Stack gap={2} className="flex-1">
                <Label htmlFor="badge-width">Width</Label>
                <UnitInput
                  id="badge-width"
                  unit="mm"
                  min={BADGE_MIN_MM}
                  max={maxWidth}
                  value={badge.widthMm}
                  invalid={hasIssue("badge.widthMm")}
                  ariaDescribedBy={fieldIssue("badge.widthMm") ? "badge-width-error" : undefined}
                  onChange={(value) => form.setFieldValue("badge.widthMm", value)}
                />
              </Stack>
              <Stack gap={2} className="flex-1">
                <Label htmlFor="badge-height">Height</Label>
                <UnitInput
                  id="badge-height"
                  unit="mm"
                  min={BADGE_MIN_MM}
                  max={maxHeight}
                  value={badge.heightMm}
                  invalid={hasIssue("badge.heightMm")}
                  ariaDescribedBy={fieldIssue("badge.heightMm") ? "badge-height-error" : undefined}
                  onChange={(value) => form.setFieldValue("badge.heightMm", value)}
                />
              </Stack>
              <Button
                variant="outline"
                size="icon"
                type="button"
                aria-label={isLandscape ? "Switch to portrait" : "Switch to landscape"}
                onClick={() => {
                  form.setFieldValue("badge.widthMm", badge.heightMm);
                  form.setFieldValue("badge.heightMm", badge.widthMm);
                }}
              >
                <HugeiconsIcon
                  icon={
                    isLandscape
                      ? OrientationImagePotraitToLandscapeIcon
                      : OrientationImageLandscapeToPotraitIcon
                  }
                  size={18}
                />
              </Button>
            </Row>
            <FieldError id="badge-width-error" message={fieldIssue("badge.widthMm")} />
            <FieldError id="badge-height-error" message={fieldIssue("badge.heightMm")} />
          </Stack>

          <UnitField
            label="Corner radius"
            path="badge.cornerRadiusMm"
            id="badge-corner-radius"
            unit="mm"
            min={MIN_BADGE_CORNER_RADIUS_MM}
            max={badgeCornerRadiusMax}
            step={0.5}
            value={badge.cornerRadiusMm}
            onChange={(value) => form.setFieldValue("badge.cornerRadiusMm", value)}
            fieldIssue={fieldIssue}
            hasIssue={hasIssue}
          />

          <UnitField
            label="Padding"
            path="badge.contentPaddingMm"
            id="badge-padding"
            unit="mm"
            min={MIN_CONTENT_PADDING_MM}
            max={MAX_CONTENT_PADDING_MM}
            step={0.5}
            value={badge.contentPaddingMm}
            onChange={(value) => form.setFieldValue("badge.contentPaddingMm", value)}
            fieldIssue={fieldIssue}
            hasIssue={hasIssue}
          />
        </Stack>
      </CardContent>
    </Card>
  );
}

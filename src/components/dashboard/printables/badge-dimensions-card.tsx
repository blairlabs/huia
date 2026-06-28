import { HugeiconsIcon } from "@hugeicons/react";
import {
  OrientationImageLandscapeToPotraitIcon,
  OrientationImagePotraitToLandscapeIcon,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { FieldError, MmField } from "./mm-field";
import {
  BADGE_MIN_MM,
  MAX_CONTENT_PADDING_MM,
  MIN_CONTENT_PADDING_MM,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
} from "./types";
import type { BadgeConfig } from "./types";
import type { PrintablesFormApi, PrintablesValidationProps } from "./printables-form-props";
import { MmInput } from "./mm-input";

export function BadgeDimensionsCard({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  const isLandscape = config.badgeWidthMm >= config.badgeHeightMm;
  const maxWidth = maxBadgeWidthMm(config.paperSize, config.sheetOrientation, config.sheetMarginMm);
  const maxHeight = maxBadgeHeightMm(
    config.paperSize,
    config.sheetOrientation,
    config.sheetMarginMm,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Badge</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Stack gap={2}>
            <Row gap={2} className="items-end">
              <Stack gap={2} className="flex-1">
                <Label htmlFor="badge-width">Width</Label>
                <MmInput
                  id="badge-width"
                  min={BADGE_MIN_MM}
                  max={maxWidth}
                  value={config.badgeWidthMm}
                  invalid={hasIssue("badgeWidthMm")}
                  onChange={(value) => form.setFieldValue("badgeWidthMm", value)}
                />
              </Stack>
              <Stack gap={2} className="flex-1">
                <Label htmlFor="badge-height">Height</Label>
                <MmInput
                  id="badge-height"
                  min={BADGE_MIN_MM}
                  max={maxHeight}
                  value={config.badgeHeightMm}
                  invalid={hasIssue("badgeWidthMm")}
                  onChange={(value) => form.setFieldValue("badgeHeightMm", value)}
                />
              </Stack>
              <Button
                variant="outline"
                size="icon"
                type="button"
                aria-label={isLandscape ? "Switch to portrait" : "Switch to landscape"}
                onClick={() => {
                  form.setFieldValue("badgeWidthMm", config.badgeHeightMm);
                  form.setFieldValue("badgeHeightMm", config.badgeWidthMm);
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
            <FieldError message={fieldIssue("badgeWidthMm")} />
          </Stack>

          <MmField
            label="Padding"
            path="contentPaddingMm"
            id="badge-padding"
            min={MIN_CONTENT_PADDING_MM}
            max={MAX_CONTENT_PADDING_MM}
            step={0.5}
            value={config.contentPaddingMm}
            onChange={(value) => form.setFieldValue("contentPaddingMm", value)}
            fieldIssue={fieldIssue}
            hasIssue={hasIssue}
          />
        </Stack>
      </CardContent>
    </Card>
  );
}

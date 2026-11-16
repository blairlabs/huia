import { RectangleHorizontalIcon, RectangleVerticalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { InlineFieldError } from "@/components/forms/field-errors";
import { BADGE_MIN_MM, badgeSideLimitsMm } from "@/features/printables/printable-types";
import type { BadgeConfig } from "@/features/printables/printable-types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";
import { UnitInput } from "@/features/printables/unit-input";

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
  const { longMm } = badgeSideLimitsMm(config.paperSize);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Badge</CardTitle>
      </CardHeader>
      <CardPanel>
        <Stack gap={2}>
          <Row gap={4} className="items-end">
            <Stack gap={2} className="flex-1">
              <Label htmlFor="badge-width">Width</Label>
              <UnitInput
                id="badge-width"
                unit="mm"
                min={BADGE_MIN_MM}
                max={longMm}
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
                max={longMm}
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
              {isLandscape ? (
                <RectangleVerticalIcon size={18} />
              ) : (
                <RectangleHorizontalIcon size={18} />
              )}
            </Button>
          </Row>
          <InlineFieldError id="badge-width-error" message={fieldIssue("badge.widthMm")} />
          <InlineFieldError id="badge-height-error" message={fieldIssue("badge.heightMm")} />
        </Stack>
      </CardPanel>
    </Card>
  );
}

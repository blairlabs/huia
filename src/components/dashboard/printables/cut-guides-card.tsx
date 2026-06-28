import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Row, Stack } from "@/components/layout";
import { ColorPicker } from "@/components/ui/color-picker";
import { FieldError, MmField } from "./mm-field";
import {
  DEFAULT_BADGE_CONFIG,
  MAX_CUT_GUIDE_RADIUS_MM,
  MAX_CUT_GUIDE_STROKE_WIDTH_MM,
  MIN_CUT_GUIDE_RADIUS_MM,
  MIN_CUT_GUIDE_STROKE_WIDTH_MM,
} from "./types";
import type { BadgeConfig } from "./types";
import type { PrintablesFormApi, PrintablesValidationProps } from "./printables-form-props";

export function CutGuidesCard({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  const cutGuideRadiusMax = Math.min(
    MAX_CUT_GUIDE_RADIUS_MM,
    Number.isFinite(config.badgeWidthMm) ? config.badgeWidthMm / 2 : MAX_CUT_GUIDE_RADIUS_MM,
    Number.isFinite(config.badgeHeightMm) ? config.badgeHeightMm / 2 : MAX_CUT_GUIDE_RADIUS_MM,
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cut guides</CardTitle>
        <CardAction>
          <form.AppField name="cutGuides">
            {(field) => (
              <Switch
                id="cut-guides"
                aria-label="Cut guides"
                checked={Boolean(field.state.value)}
                onBlur={field.handleBlur}
                onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
              />
            )}
          </form.AppField>
        </CardAction>
      </CardHeader>
      {config.cutGuides ? (
        <CardContent>
          <Stack gap={3}>
            <Stack gap={2}>
              <Label htmlFor="cut-guide-colour">Colour</Label>
              <ColorPicker
                id="cut-guide-colour"
                value={config.cutGuideColor}
                fallbackColor={DEFAULT_BADGE_CONFIG.cutGuideColor}
                onChange={(next) => form.setFieldValue("cutGuideColor", next)}
                swatchAriaLabel="Cut guide colour"
                hexAriaLabel="Cut guide colour hex code"
              />
            </Stack>
            <Row gap={2}>
              <MmField
                label="Line thickness"
                path="cutGuideStrokeWidthMm"
                id="cut-guide-stroke-width"
                className="flex-1"
                min={MIN_CUT_GUIDE_STROKE_WIDTH_MM}
                max={MAX_CUT_GUIDE_STROKE_WIDTH_MM}
                step={0.1}
                value={config.cutGuideStrokeWidthMm}
                hideError
                onChange={(value) => form.setFieldValue("cutGuideStrokeWidthMm", value)}
                fieldIssue={fieldIssue}
                hasIssue={hasIssue}
              />
              <MmField
                label="Corner radius"
                path="cutGuideRadiusMm"
                id="cut-guide-radius"
                className="flex-1"
                min={MIN_CUT_GUIDE_RADIUS_MM}
                max={cutGuideRadiusMax}
                step={0.5}
                value={config.cutGuideRadiusMm}
                hideError
                onChange={(value) => form.setFieldValue("cutGuideRadiusMm", value)}
                fieldIssue={fieldIssue}
                hasIssue={hasIssue}
              />
            </Row>
            <FieldError message={fieldIssue("cutGuideColor")} />
            <FieldError message={fieldIssue("cutGuideStrokeWidthMm")} />
            <FieldError message={fieldIssue("cutGuideRadiusMm")} />
          </Stack>
        </CardContent>
      ) : null}
    </Card>
  );
}

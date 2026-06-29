import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Stack } from "@/components/layout";
import { ColorPicker } from "@/components/ui/color-picker";
import { FieldError, UnitField } from "@/components/dashboard/printables/unit-field";
import {
  DEFAULT_BADGE_CONFIG,
  MAX_CUT_GUIDE_STROKE_WIDTH_MM,
  MIN_CUT_GUIDE_STROKE_WIDTH_MM,
} from "@/components/dashboard/printables/types";
import type { BadgeConfig } from "@/components/dashboard/printables/types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/components/dashboard/printables/printables-form-props";

export function CutGuidesCard({
  config,
  form,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  const { cutGuides } = config;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cut guides</CardTitle>
        <CardAction>
          <form.AppField name="cutGuides.enabled">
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
      {cutGuides.enabled ? (
        <CardContent>
          <Stack gap={3}>
            <Stack gap={2}>
              <Label htmlFor="cut-guide-colour">Colour</Label>
              <ColorPicker
                id="cut-guide-colour"
                value={cutGuides.color}
                fallbackColor={DEFAULT_BADGE_CONFIG.cutGuides.color}
                onChange={(next) => form.setFieldValue("cutGuides.color", next)}
                swatchAriaLabel="Cut guide colour"
                hexAriaLabel="Cut guide colour hex code"
              />
            </Stack>
            <UnitField
              label="Line thickness"
              path="cutGuides.strokeWidthMm"
              id="cut-guide-stroke-width"
              unit="mm"
              min={MIN_CUT_GUIDE_STROKE_WIDTH_MM}
              max={MAX_CUT_GUIDE_STROKE_WIDTH_MM}
              step={0.1}
              value={cutGuides.strokeWidthMm}
              onChange={(value) => form.setFieldValue("cutGuides.strokeWidthMm", value)}
              fieldIssue={fieldIssue}
              hasIssue={hasIssue}
            />
            <FieldError message={fieldIssue("cutGuides.color")} />
            <FieldError message={fieldIssue("cutGuides.strokeWidthMm")} />
          </Stack>
        </CardContent>
      ) : null}
    </Card>
  );
}

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { FieldError, UnitField } from "@/features/printables/unit-field";
import type { BadgeConfig } from "@/features/printables/printable-types";
import type {
  ParticipantField,
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";
import { MAX_FLAG_HEIGHT_MM, MIN_FLAG_HEIGHT_MM } from "@/shared/badge-config";

const NO_FLAG = "";

export function FlagCard({
  config,
  form,
  fields,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  fields: ParticipantField[];
} & PrintablesValidationProps) {
  const countryFields = fields.filter(
    (field) => field.type === "country" && field.archivedAt === undefined,
  );

  const savedFieldUnavailable =
    config.flagFieldKey !== undefined &&
    !countryFields.some((field) => field.key === config.flagFieldKey);

  const options = [
    { label: "No flag", value: NO_FLAG },
    ...countryFields.map((field) => ({ label: field.label, value: field.key })),
    ...(savedFieldUnavailable && config.flagFieldKey
      ? [{ label: "Archived or deleted field", value: config.flagFieldKey }]
      : []),
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Flag</CardTitle>
        <CardDescription>Prints each participant’s flag above the middle lines.</CardDescription>
      </CardHeader>
      <CardContent>
        {countryFields.length === 0 && !savedFieldUnavailable ? (
          <Text variant="muted">Add a Country participant field to print flags.</Text>
        ) : (
          <Stack gap={4}>
            <Stack gap={2}>
              <Label htmlFor="flag-field">Country field</Label>
              <Select
                items={options}
                value={config.flagFieldKey ?? NO_FLAG}
                onValueChange={(value) =>
                  form.setFieldValue("flagFieldKey", value ? value : undefined)
                }
              >
                <SelectTrigger id="flag-field" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Stack>
            {savedFieldUnavailable ? (
              <FieldError message="This field is no longer active. Choose another field or No flag before saving." />
            ) : null}
            {config.flagFieldKey && !savedFieldUnavailable ? (
              <UnitField
                label="Height"
                path="flagHeightMm"
                id="flag-height"
                unit="mm"
                min={MIN_FLAG_HEIGHT_MM}
                max={MAX_FLAG_HEIGHT_MM}
                step={1}
                value={config.flagHeightMm}
                onChange={(value) => form.setFieldValue("flagHeightMm", value)}
                fieldIssue={fieldIssue}
                hasIssue={hasIssue}
              />
            ) : null}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

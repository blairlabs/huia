import { Card, CardDescription, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Stack } from "@/components/layout";
import { isBadgeSizeValid, type BadgeConfig } from "@/features/printables/printable-types";
import type { PrintablesFormApi } from "@/features/printables/printables-form-props";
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

export function SheetSettingsCard({
  config,
  form,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
}) {
  const perSheet = badgesPerSheetLabel(config);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sheet</CardTitle>
        {perSheet ? <CardDescription>{perSheet}</CardDescription> : null}
      </CardHeader>
      <CardPanel>
        <Stack gap={2}>
          <Label htmlFor="paper-size">Paper size</Label>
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
      </CardPanel>
    </Card>
  );
}

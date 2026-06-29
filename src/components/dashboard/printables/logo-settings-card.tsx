import { Link } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import type { Id } from "@/convex/_generated/dataModel";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Row, Stack } from "@/components/layout";
import { SponsorLogos } from "@/components/dashboard/printables/sponsor-logos";
import {
  HORIZONTAL_ALIGNMENTS,
  selectedHorizontalAlignment,
} from "@/components/dashboard/printables/constants";
import { FieldError, UnitField } from "@/components/dashboard/printables/unit-field";
import {
  LOGO_SIZE_MIN_MM,
  MAX_LOGO_TEXT_GAP_MM,
  MAX_SPONSOR_LOGO_GAP_MM,
  MIN_LOGO_TEXT_GAP_MM,
  MIN_SPONSOR_LOGO_GAP_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
} from "@/components/dashboard/printables/types";
import type {
  BadgeConfig,
  BadgeHorizontalAlignment,
} from "@/components/dashboard/printables/types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
  SponsorLogo,
} from "@/components/dashboard/printables/printables-form-props";

function LogoAlignmentSelect({
  id,
  value,
  onValueChange,
}: {
  id: string;
  value: BadgeHorizontalAlignment;
  onValueChange: (value: BadgeHorizontalAlignment) => void;
}) {
  const selected = selectedHorizontalAlignment(value);

  return (
    <Stack gap={2}>
      <Label htmlFor={id}>Alignment</Label>
      <Select
        value={value}
        onValueChange={(next) => onValueChange(next as BadgeHorizontalAlignment)}
      >
        <SelectTrigger id={id} className="w-full">
          <span data-slot="select-value">
            <HugeiconsIcon icon={selected.textIcon} size={16} />
            {selected.label}
          </span>
        </SelectTrigger>
        <SelectContent align="start">
          {HORIZONTAL_ALIGNMENTS.map((alignment) => (
            <SelectItem key={alignment.value} value={alignment.value}>
              <HugeiconsIcon icon={alignment.textIcon} size={16} />
              {alignment.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Stack>
  );
}

export function OrgLogoSettingsCard({
  config,
  form,
  orgSlug,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  orgSlug: string;
} & PrintablesValidationProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Organisation logo</CardTitle>
        <CardAction>
          <form.AppField name="showLogo">
            {(field) => (
              <Switch
                id="show-logo"
                aria-label="Organisation logo"
                checked={Boolean(field.state.value)}
                onBlur={field.handleBlur}
                onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
              />
            )}
          </form.AppField>
        </CardAction>
      </CardHeader>
      {config.showLogo ? (
        <CardContent>
          <Stack gap={4}>
            <Link
              to="/dashboard/$org/settings"
              params={{ org: orgSlug }}
              className={buttonVariants({ variant: "outline" })}
            >
              Change organisation logo
            </Link>
            <LogoAlignmentSelect
              id="org-logo-alignment"
              value={config.orgLogoAlignment}
              onValueChange={(value) => form.setFieldValue("orgLogoAlignment", value)}
            />
            <UnitField
              label="Height"
              path="orgLogoHeightMm"
              id="org-logo-height"
              unit="mm"
              min={LOGO_SIZE_MIN_MM}
              max={ORG_LOGO_SIZE_MAX_MM}
              value={config.orgLogoHeightMm}
              hideError
              onChange={(value) => form.setFieldValue("orgLogoHeightMm", value)}
              fieldIssue={fieldIssue}
              hasIssue={hasIssue}
            />
            <UnitField
              label="Text gap"
              path="orgLogoTextGapMm"
              id="org-logo-text-gap"
              unit="mm"
              min={MIN_LOGO_TEXT_GAP_MM}
              max={MAX_LOGO_TEXT_GAP_MM}
              step={0.1}
              value={config.orgLogoTextGapMm}
              hideError
              onChange={(value) => form.setFieldValue("orgLogoTextGapMm", value)}
              fieldIssue={fieldIssue}
              hasIssue={hasIssue}
            />
            <FieldError message={fieldIssue("orgLogoHeightMm")} />
            <FieldError message={fieldIssue("orgLogoTextGapMm")} />
          </Stack>
        </CardContent>
      ) : null}
    </Card>
  );
}

export function SponsorLogosSettingsCard({
  config,
  form,
  eventId,
  sponsorLogos,
  templateSaved,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  eventId: Id<"events">;
  sponsorLogos: SponsorLogo[];
  templateSaved: boolean;
} & PrintablesValidationProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle id="sponsor-logos-heading">Sponsor logos</CardTitle>
        <CardAction>
          <form.AppField name="showSponsorLogos">
            {(field) => (
              <Switch
                id="show-sponsor-logos"
                aria-label="Sponsor logos"
                checked={Boolean(field.state.value)}
                onBlur={field.handleBlur}
                onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
              />
            )}
          </form.AppField>
        </CardAction>
      </CardHeader>
      {config.showSponsorLogos ? (
        <CardContent>
          <Stack gap={4}>
            <Stack gap={4}>
              <Row gap={4}>
                <UnitField
                  label="Height"
                  path="sponsorLogoHeightMm"
                  id="sponsor-logo-height"
                  className="flex-1"
                  unit="mm"
                  min={LOGO_SIZE_MIN_MM}
                  max={SPONSOR_LOGO_SIZE_MAX_MM}
                  value={config.sponsorLogoHeightMm}
                  hideError
                  onChange={(value) => form.setFieldValue("sponsorLogoHeightMm", value)}
                  fieldIssue={fieldIssue}
                  hasIssue={hasIssue}
                />
                <UnitField
                  label="Gap"
                  path="sponsorLogoGapMm"
                  id="sponsor-gap"
                  className="flex-1"
                  unit="mm"
                  min={MIN_SPONSOR_LOGO_GAP_MM}
                  max={MAX_SPONSOR_LOGO_GAP_MM}
                  step={0.1}
                  value={config.sponsorLogoGapMm}
                  hideError
                  onChange={(value) => form.setFieldValue("sponsorLogoGapMm", value)}
                  fieldIssue={fieldIssue}
                  hasIssue={hasIssue}
                />
              </Row>
              <LogoAlignmentSelect
                id="sponsor-logo-alignment"
                value={config.sponsorLogoAlignment}
                onValueChange={(value) => form.setFieldValue("sponsorLogoAlignment", value)}
              />
              <UnitField
                label="Text gap"
                path="sponsorLogoTextGapMm"
                id="sponsor-logo-text-gap"
                unit="mm"
                min={MIN_LOGO_TEXT_GAP_MM}
                max={MAX_LOGO_TEXT_GAP_MM}
                step={0.1}
                value={config.sponsorLogoTextGapMm}
                hideError
                onChange={(value) => form.setFieldValue("sponsorLogoTextGapMm", value)}
                fieldIssue={fieldIssue}
                hasIssue={hasIssue}
              />
              <FieldError message={fieldIssue("sponsorLogoHeightMm")} />
              <FieldError message={fieldIssue("sponsorLogoGapMm")} />
              <FieldError message={fieldIssue("sponsorLogoTextGapMm")} />
            </Stack>
            <SponsorLogos
              eventId={eventId}
              logos={sponsorLogos}
              templateSaved={templateSaved}
              labelledBy="sponsor-logos-heading"
            />
          </Stack>
        </CardContent>
      ) : null}
    </Card>
  );
}

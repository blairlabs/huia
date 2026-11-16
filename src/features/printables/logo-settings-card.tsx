import { Link } from "@tanstack/react-router";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Stack } from "@/components/layout";
import { SponsorLogos } from "@/features/printables/sponsor-logos";
import { InlineFieldError } from "@/components/forms/field-errors";
import { UnitField } from "@/features/printables/unit-field";
import {
  LOGO_SIZE_MIN_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  type BadgeConfig,
} from "@/features/printables/printable-types";
import type {
  PrintablesFormApi,
  PrintablesValidationProps,
  SponsorLogo,
} from "@/features/printables/printables-form-props";

export function OrgLogoSettingsCard({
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
        <CardTitle>Organisation logo</CardTitle>
        <CardAction>
          <form.AppField name="showLogo">
            {(field) => (
              <Switch
                id="show-logo"
                aria-label="Organisation logo"
                checked={Boolean(field.state.value)}
                onBlur={field.handleBlur}
                onCheckedChange={(checked) => field.handleChange(checked)}
              />
            )}
          </form.AppField>
        </CardAction>
      </CardHeader>
      {config.showLogo ? (
        <CardPanel>
          <Stack gap={4}>
            <Button variant="outline" render={<Link to="/dashboard/settings/branding" />}>
              Change organisation logo
            </Button>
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
            <InlineFieldError message={fieldIssue("orgLogoHeightMm")} />
          </Stack>
        </CardPanel>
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
                onCheckedChange={(checked) => field.handleChange(checked)}
              />
            )}
          </form.AppField>
        </CardAction>
      </CardHeader>
      {config.showSponsorLogos ? (
        <CardPanel>
          <Stack gap={4}>
            <UnitField
              label="Height"
              path="sponsorLogoHeightMm"
              id="sponsor-logo-height"
              unit="mm"
              min={LOGO_SIZE_MIN_MM}
              max={SPONSOR_LOGO_SIZE_MAX_MM}
              value={config.sponsorLogoHeightMm}
              hideError
              onChange={(value) => form.setFieldValue("sponsorLogoHeightMm", value)}
              fieldIssue={fieldIssue}
              hasIssue={hasIssue}
            />
            <InlineFieldError message={fieldIssue("sponsorLogoHeightMm")} />
            <SponsorLogos
              eventId={eventId}
              logos={sponsorLogos}
              templateSaved={templateSaved}
              labelledBy="sponsor-logos-heading"
            />
          </Stack>
        </CardPanel>
      ) : null}
    </Card>
  );
}

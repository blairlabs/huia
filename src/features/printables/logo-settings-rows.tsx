import { Link } from "@tanstack/react-router";
import type { Id } from "@/convex/_generated/dataModel";
import { TextLink } from "@/components/text-link";
import { SettingsRow } from "@/components/settings/settings-layout";
import { SponsorLogos } from "@/features/printables/sponsor-logos";
import { SwitchSettingRow, UnitSettingRow } from "@/features/printables/printables-setting-rows";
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

export function OrgLogoRows({
  config,
  form,
  ...validation
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
} & PrintablesValidationProps) {
  return (
    <>
      <SwitchSettingRow
        label="Organisation logo"
        description={
          <TextLink render={<Link to="/dashboard/settings/branding" />} underline="always">
            Change organisation logo
          </TextLink>
        }
        name="showLogo"
        id="show-logo"
        form={form}
      />
      {config.showLogo ? (
        <UnitSettingRow
          label="Organisation logo height"
          path="orgLogoHeightMm"
          id="org-logo-height"
          unit="mm"
          min={LOGO_SIZE_MIN_MM}
          max={ORG_LOGO_SIZE_MAX_MM}
          value={config.orgLogoHeightMm}
          onChange={(value) => form.setFieldValue("orgLogoHeightMm", value)}
          {...validation}
        />
      ) : null}
    </>
  );
}

export function SponsorLogoRows({
  config,
  form,
  eventId,
  sponsorLogos,
  templateSaved,
  ...validation
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  eventId: Id<"events">;
  sponsorLogos: SponsorLogo[];
  templateSaved: boolean;
} & PrintablesValidationProps) {
  return (
    <>
      <SwitchSettingRow
        label={<span id="sponsor-logos-label">Sponsor logos</span>}
        name="showSponsorLogos"
        id="show-sponsor-logos"
        form={form}
      />
      {config.showSponsorLogos ? (
        <>
          <UnitSettingRow
            label="Sponsor logo height"
            path="sponsorLogoHeightMm"
            id="sponsor-logo-height"
            unit="mm"
            min={LOGO_SIZE_MIN_MM}
            max={SPONSOR_LOGO_SIZE_MAX_MM}
            value={config.sponsorLogoHeightMm}
            onChange={(value) => form.setFieldValue("sponsorLogoHeightMm", value)}
            {...validation}
          />
          <SettingsRow label="Sponsor logo files" description="Drag to reorder." control="block">
            <SponsorLogos
              eventId={eventId}
              logos={sponsorLogos}
              templateSaved={templateSaved}
              labelledBy="sponsor-logos-label"
            />
          </SettingsRow>
        </>
      ) : null}
    </>
  );
}

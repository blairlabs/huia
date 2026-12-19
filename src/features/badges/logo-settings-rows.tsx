import type { Id } from "@/convex/_generated/dataModel";
import { SettingsRow } from "@/components/settings/settings-layout";
import { SponsorLogos } from "@/features/badges/sponsor-logos";
import { SwitchSettingRow, UnitSettingRow } from "@/features/badges/badges-setting-rows";
import {
  LOGO_SIZE_MIN_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
} from "@/features/badges/badge-types";
import type { BadgeConfig } from "@/features/badges/badge-types";
import type {
  BadgesFormApi,
  BadgesValidationProps,
  SponsorLogo,
} from "@/features/badges/badges-form-props";

/**
 * Renders the Organisation logo visibility toggle and height control for the badge when shown.
 */
export function OrgLogoRows({
  config,
  form,
  ...validation
}: {
  config: BadgeConfig;
  form: BadgesFormApi;
} & BadgesValidationProps) {
  return (
    <>
      <SwitchSettingRow label="Organisation logo" name="showLogo" id="show-logo" form={form} />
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

/**
 * Renders the Sponsor logo visibility toggle, height control, and logo upload and reorder list when shown.
 */
export function SponsorLogoRows({
  config,
  form,
  eventId,
  sponsorLogos,
  templateSaved,
  ...validation
}: {
  config: BadgeConfig;
  form: BadgesFormApi;
  eventId: Id<"events">;
  sponsorLogos: SponsorLogo[];
  templateSaved: boolean;
} & BadgesValidationProps) {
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
          <SettingsRow
            label="Sponsor logo files"
            description={sponsorLogos.length > 1 ? "Drag to reorder." : undefined}
            control="block"
          >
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

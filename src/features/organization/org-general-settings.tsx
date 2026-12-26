import { useMemo } from "react";
import { useMutation } from "convex/react";
import { Result } from "effect";
import { api } from "@/convex/_generated/api";
import type { Org } from "@/lib/use-org";
import { AutoSaveInput, AutoSaveSelect } from "@/components/settings/auto-save-controls";
import { AutoSaveRichText } from "@/components/settings/auto-save-rich-text";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-layout";
import { parseRichTextField } from "@/components/rich-text/rich-text-content";
import { OrgSettingsPage } from "@/features/organization/org-settings-page";
import { supportedTimeZones } from "@/lib/format";
import { orgCountry, phoneCountries } from "@/shared/phone";
import { organizationNameSchema, publicDescriptionError } from "@/shared/organizations";
import { schemaValidator } from "@/lib/schema-validator";

const PUBLIC_DESCRIPTION_SAVE_FAILED =
  "Could not save the public description. Edit it and try again.";

const validateOrganizationName = schemaValidator(organizationNameSchema);

/** Organisation settings for name, public description, time zone, and country; fields are editable only for Admins. */
export function OrgGeneralSettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);
  const updateTimeZone = useMutation(api.organizations.updateTimeZone);
  const updateCountry = useMutation(api.organizations.updateCountry);
  const zones = useMemo(() => new Set(supportedTimeZones()), []);

  const countryOptions = useMemo(
    () =>
      phoneCountries().map((country) => ({
        value: country.code,
        label: `${country.name} (${country.dialCode})`,
      })),
    [],
  );

  const timeZoneOptions = (zones.has(org.timeZone) ? [...zones] : [org.timeZone, ...zones]).map(
    (zone) => ({ value: zone, label: zone }),
  );

  return (
    <OrgSettingsPage
      title="General"
      description="The organisation's name, how it introduces itself, how it tells time, and its country."
      isAdmin={isAdmin}
    >
      <SettingsSection title="Details">
        <SettingsGroup>
          <SettingsRow label="Name" htmlFor="org-name">
            <AutoSaveInput
              id="org-name"
              value={org.name}
              disabled={!isAdmin}
              validate={validateOrganizationName}
              errorLabel="Could not save the organisation name. Try again."
              onSave={(name) => update({ name })}
            />
          </SettingsRow>
          <SettingsRow
            label="Public description"
            labelId="org-public-description-label"
            control="block"
          >
            <AutoSaveRichText
              value={org.publicDescription}
              aria-labelledby="org-public-description-label"
              disabled={!isAdmin}
              errorLabel={PUBLIC_DESCRIPTION_SAVE_FAILED}
              validate={(value) => {
                const parsed = parseRichTextField(value);

                return Result.isFailure(parsed)
                  ? PUBLIC_DESCRIPTION_SAVE_FAILED
                  : publicDescriptionError(parsed.success);
              }}
              onSave={async (content) => {
                const parsed = parseRichTextField(content);

                if (Result.isFailure(parsed)) {
                  return { ok: false, message: PUBLIC_DESCRIPTION_SAVE_FAILED };
                }

                return await update({ publicDescription: parsed.success });
              }}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Time">
        <SettingsGroup>
          <SettingsRow label="Time zone" htmlFor="time-zone" control="narrow">
            <AutoSaveSelect
              id="time-zone"
              value={org.timeZone}
              options={timeZoneOptions}
              disabled={!isAdmin}
              errorLabel="Could not save the time zone. Try again."
              onSave={(timeZone) => updateTimeZone({ timeZone })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Country">
        <SettingsGroup>
          <SettingsRow label="Country" htmlFor="org-country" control="narrow">
            <AutoSaveSelect
              id="org-country"
              value={orgCountry(org)}
              options={countryOptions}
              disabled={!isAdmin}
              errorLabel="Could not save the country. Try again."
              onSave={(country) => updateCountry({ country })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    </OrgSettingsPage>
  );
}

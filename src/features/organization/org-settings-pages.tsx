import { DEFAULT_ACCENT_COLOR } from "@/shared/design-colors";
import { useMemo } from "react";
import type { ReactNode } from "react";
import { useMutation } from "convex/react";
import { Result } from "effect";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { Text } from "@/components/text";
import {
  AutoSaveColor,
  AutoSaveInput,
  AutoSaveRichText,
  AutoSaveSelect,
} from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { parseRichTextField } from "@/components/rich-text/rich-text-content";
import { LogoUpload } from "@/features/organization/logo-upload";
import { AccentPreview } from "@/features/organization/accent-preview";
import { supportedTimeZones } from "@/lib/format";
import { orgCountry, phoneCountries } from "@/shared/phone";
import {
  POLICY_URL_FIELDS,
  POLICY_URL_LABELS,
  organizationNameSchema,
  policyUrlSchema,
  publicDescriptionError,
} from "@/shared/organizations";
import type { PolicyUrlField } from "@/shared/organizations";
import { OrganizationLinksSection } from "@/features/organization/organization-links-section";
import { schemaValidator } from "@/lib/schema-validator";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const PUBLIC_DESCRIPTION_SAVE_FAILED =
  "Could not save the public description. Edit it and try again.";

const validateOrganizationName = schemaValidator(organizationNameSchema);

function OrgSettingsPage({
  title,
  description,
  isAdmin,
  children,
}: {
  title: string;
  description: string;
  isAdmin: boolean;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      title={title}
      description={description}
      autoSave={isAdmin}
      notice={
        isAdmin ? null : <Text variant="caption">Only admins can edit organisation settings.</Text>
      }
    >
      {children}
    </SettingsPage>
  );
}

/** Organisation settings for name, public description, time zone, and country; fields are editable only for Admins. */
export function OrgGeneralSettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);
  const updateTimeZone = useMutation(api.organizations.updateTimeZone);
  const updateCountry = useMutation(api.organizations.updateCountry);
  const zones = useMemo(() => supportedTimeZones(), []);

  const countryOptions = useMemo(
    () =>
      phoneCountries().map((country) => ({
        value: country.code,
        label: `${country.name} (${country.dialCode})`,
      })),
    [],
  );

  const timeZoneOptions = (zones.includes(org.timeZone) ? zones : [org.timeZone, ...zones]).map(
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

/** Organisation branding settings for icon, logo, and accent colour with a live preview, editable only for Admins. */
export function OrgBrandingSettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  return (
    <OrgSettingsPage
      title="Branding"
      description="How the organisation looks on its public pages and in the dashboard."
      isAdmin={isAdmin}
    >
      <SettingsSection title="Images">
        <SettingsGroup>
          <LogoUpload kind="icon" currentPreview={org.iconPreview} disabled={!isAdmin} />
          <LogoUpload kind="logo" currentPreview={org.logoPreview} disabled={!isAdmin} />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Colour">
        <SettingsGroup>
          <SettingsRow label="Accent colour" htmlFor="accent" control="block">
            <AutoSaveColor
              id="accent"
              value={org.accentColor ?? DEFAULT_ACCENT_COLOR}
              disabled={!isAdmin}
              fallbackColor={DEFAULT_ACCENT_COLOR}
              swatchAriaLabel="Accent colour"
              hexAriaLabel="Accent colour hex code"
              errorLabel="Could not save the accent colour. Try again."
              onSave={(accentColor) => update({ accentColor })}
              renderPreview={(accent) => <AccentPreview accent={accent} />}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    </OrgSettingsPage>
  );
}

type OrgLink = {
  key: PolicyUrlField;
  label: string;
  errorName: string;
  placeholder: string;
  validate: (value: string) => string | undefined;
};

const POLICY_URL_PLACEHOLDERS: Record<PolicyUrlField, string> = {
  termsUrl: "https://docs.example.com/terms",
  privacyUrl: "https://docs.example.com/privacy",
  refundPolicyUrl: "https://docs.example.com/refunds",
};

const policyLinks: ReadonlyArray<OrgLink> = POLICY_URL_FIELDS.map((key) => ({
  key,
  label: POLICY_URL_LABELS[key],
  errorName: POLICY_URL_LABELS[key].toLowerCase(),
  placeholder: POLICY_URL_PLACEHOLDERS[key],
  validate: schemaValidator(policyUrlSchema(key)),
}));

function OrgLinkRows({
  org,
  links,
  isAdmin,
}: {
  org: Org;
  links: ReadonlyArray<OrgLink>;
  isAdmin: boolean;
}) {
  const update = useMutation(api.organizations.updateBranding);

  return (
    <SettingsGroup>
      {links.map((link) => (
        <SettingsRow key={link.key} label={link.label} htmlFor={`link-${link.key}`}>
          <AutoSaveInput
            id={`link-${link.key}`}
            type="url"
            placeholder={link.placeholder}
            value={org[link.key] ?? ""}
            disabled={!isAdmin}
            validate={link.validate}
            errorLabel={`Could not save the ${link.errorName} link. Try again.`}
            onSave={(url) => update({ [link.key]: url || null })}
          />
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}

/** Organisation settings for public Organisation links and the three policy URL fields, editable only for Admins. */
export function OrgLinkSettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  return (
    <OrgSettingsPage
      title="Links"
      description="Organisation links and policy links shown on public pages."
      isAdmin={isAdmin}
    >
      <OrganizationLinksSection links={org.links} isAdmin={isAdmin} />

      <SettingsSection title="Policies">
        <OrgLinkRows org={org} links={policyLinks} isAdmin={isAdmin} />
      </SettingsSection>
    </OrgSettingsPage>
  );
}

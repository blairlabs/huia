import { DEFAULT_ACCENT_COLOR } from "@/shared/design-colors";
import { useMemo, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { Text } from "@/components/text";
import {
  AutoSaveColor,
  AutoSaveInput,
  AutoSaveRichText,
  AutoSaveSelect,
  AutoSaveSwitch,
} from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { richTextFieldSchema } from "@/components/rich-text/rich-text-content";
import { LogoUpload } from "@/features/organization/logo-upload";
import { AccentPreview } from "@/features/organization/accent-preview";
import { supportedTimeZones } from "@/lib/format";
import { phoneCountries, phoneCountryOrDefault } from "@/shared/phone";
import {
  POLICY_URL_FIELDS,
  POLICY_URL_LABELS,
  organizationNameSchema,
  policyUrlSchema,
  publicDescriptionError,
  type PolicyUrlField,
} from "@/shared/organizations";
import { OrganizationLinksSection } from "@/features/organization/organization-links-section";
import { schemaValidator } from "@/lib/schema-validator";
import { aiAssistantsAllowed } from "@/shared/mcp";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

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

export function OrgGeneralSettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);
  const updateTimeZone = useMutation(api.organizations.updateTimeZone);
  const updatePhoneCountry = useMutation(api.organizations.updatePhoneCountry);
  const setAllowAiAssistants = useMutation(api.organizations.setAllowAiAssistants);
  const zones = useMemo(() => supportedTimeZones(), []);

  const phoneCountryOptions = useMemo(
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
      description="The organisation's name, how it introduces itself, how it tells time, how it reads phone numbers, and whether AI assistants can connect."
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
              errorLabel="Could not save the organisation name"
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
              errorLabel="Could not save the public description"
              validate={(value) => publicDescriptionError(richTextFieldSchema.parse(value))}
              onSave={(content) =>
                update({ publicDescription: richTextFieldSchema.parse(content) })
              }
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
              errorLabel="Could not save the time zone"
              onSave={(timeZone) => updateTimeZone({ timeZone })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Phone numbers">
        <SettingsGroup>
          <SettingsRow label="Phone country" htmlFor="phone-country" control="narrow">
            <AutoSaveSelect
              id="phone-country"
              value={phoneCountryOrDefault(org.phoneCountry)}
              options={phoneCountryOptions}
              disabled={!isAdmin}
              errorLabel="Could not save the phone country"
              onSave={(phoneCountry) => updatePhoneCountry({ phoneCountry })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="AI assistants">
        <SettingsGroup>
          <SettingsRow
            label="Allow AI assistants"
            htmlFor="allow-ai-assistants"
            description="Let admins and helpers connect an AI assistant, such as Claude or ChatGPT, that acts as them. Turning this off disconnects every connected app."
            control="compact"
          >
            <AutoSaveSwitch
              id="allow-ai-assistants"
              checked={aiAssistantsAllowed(org)}
              disabled={!isAdmin}
              errorLabel="Could not save the AI assistant setting"
              onSave={(allowed) => setAllowAiAssistants({ allowed })}
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    </OrgSettingsPage>
  );
}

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
              errorLabel="Could not save the accent colour"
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
            errorLabel={`Could not save the ${link.errorName} link`}
            onSave={(url) => update({ [link.key]: url || null })}
          />
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}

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

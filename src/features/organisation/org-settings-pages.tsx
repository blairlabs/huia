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
} from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { richTextFieldSchema } from "@/components/rich-text/rich-text-content";
import { LogoUpload } from "@/features/organisation/logo-upload";
import { AccentPreview } from "@/features/organisation/accent-preview";
import { supportedTimeZones } from "@/lib/format";
import {
  POLICY_URL_FIELDS,
  POLICY_URL_LABELS,
  SOCIAL_LINK_FIELDS,
  SOCIAL_LINK_LABELS,
  organisationNameSchema,
  policyUrlSchema,
  publicDescriptionError,
  socialLinkSchema,
  type PolicyUrlField,
  type SocialLinkField,
} from "@/shared/organisations";
import { schemaValidator } from "@/lib/schema-validator";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const validateOrganisationName = schemaValidator(organisationNameSchema);
const DEFAULT_ACCENT = "#18181b";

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
  const zones = useMemo(() => supportedTimeZones(), []);

  const timeZoneOptions = (zones.includes(org.timeZone) ? zones : [org.timeZone, ...zones]).map(
    (zone) => ({ value: zone, label: zone }),
  );

  return (
    <OrgSettingsPage
      title="General"
      description="The organisation's name, how it introduces itself, and how it tells time."
      isAdmin={isAdmin}
    >
      <SettingsSection title="Details">
        <SettingsGroup>
          <SettingsRow label="Name" htmlFor="org-name">
            <AutoSaveInput
              id="org-name"
              value={org.name}
              disabled={!isAdmin}
              validate={validateOrganisationName}
              errorLabel="Could not save the organisation name"
              onSave={(name) => update({ name })}
            />
          </SettingsRow>
          <SettingsRow label="Public description" control="block">
            <AutoSaveRichText
              value={org.publicDescription}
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
              value={org.accentColor ?? DEFAULT_ACCENT}
              disabled={!isAdmin}
              fallbackColor={DEFAULT_ACCENT}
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
  key: PolicyUrlField | SocialLinkField;
  label: string;
  errorName: string;
  placeholder: string;
  validate: (value: string) => string | undefined;
};

const SOCIAL_LINK_PLACEHOLDERS: Record<SocialLinkField, string> = {
  websiteUrl: "https://example.com",
  instagramUrl: "https://instagram.com/yourorganisation",
  xUrl: "https://x.com/yourorganisation",
  linkedinUrl: "https://linkedin.com/company/yourorganisation",
};

const POLICY_URL_PLACEHOLDERS: Record<PolicyUrlField, string> = {
  termsUrl: "https://docs.example.com/terms",
  privacyUrl: "https://docs.example.com/privacy",
  refundPolicyUrl: "https://docs.example.com/refunds",
};

const socialLinks: ReadonlyArray<OrgLink> = SOCIAL_LINK_FIELDS.map((key) => ({
  key,
  label: SOCIAL_LINK_LABELS[key],
  errorName: SOCIAL_LINK_LABELS[key],
  placeholder: SOCIAL_LINK_PLACEHOLDERS[key],
  validate: schemaValidator(socialLinkSchema(key)),
}));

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
      description="Links that open in a new tab on public pages. Leave one blank to hide it."
      isAdmin={isAdmin}
    >
      <SettingsSection title="Social">
        <OrgLinkRows org={org} links={socialLinks} isAdmin={isAdmin} />
      </SettingsSection>

      <SettingsSection title="Policies">
        <OrgLinkRows org={org} links={policyLinks} isAdmin={isAdmin} />
      </SettingsSection>
    </OrgSettingsPage>
  );
}

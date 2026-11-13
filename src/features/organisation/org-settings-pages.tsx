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
import { richTextToPlainText } from "@/shared/rich-text-plain-text";
import { POLICY_URL_MAX_CHARS } from "@/shared/limits";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const PUBLIC_DESCRIPTION_MAX_CHARS = 500;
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
              validate={(value) => (value === "" ? "Organisation name is required" : undefined)}
              errorLabel="Could not save the organisation name"
              onSave={(name) => update({ name })}
            />
          </SettingsRow>
          <SettingsRow
            label="Public description"
            description="Shown at the top of the organisation page."
            control="block"
          >
            <AutoSaveRichText
              value={org.publicDescription}
              disabled={!isAdmin}
              errorLabel="Could not save the public description"
              validate={(value) =>
                richTextToPlainText(richTextFieldSchema.parse(value)).length >
                PUBLIC_DESCRIPTION_MAX_CHARS
                  ? `Keep the public description under ${PUBLIC_DESCRIPTION_MAX_CHARS} characters`
                  : undefined
              }
              onSave={(content) =>
                update({ publicDescription: richTextFieldSchema.parse(content) })
              }
            />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Time">
        <SettingsGroup>
          <SettingsRow
            label="Time zone"
            htmlFor="time-zone"
            description="Sets when 'today' changes for upcoming events, and how scheduled and sent times are shown."
          >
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
          <SettingsRow
            label="Icon"
            description="A square mark shown beside the organisation name in the dashboard and on public pages."
            control="block"
          >
            <LogoUpload kind="icon" currentPreview={org.iconPreview} disabled={!isAdmin} />
          </SettingsRow>
          <SettingsRow label="Logo" description="Printed on name badges." control="block">
            <LogoUpload kind="logo" currentPreview={org.logoPreview} disabled={!isAdmin} />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Colour">
        <SettingsGroup>
          <SettingsRow
            label="Accent colour"
            htmlFor="accent"
            description="Used for buttons and highlights on public pages and in the dashboard."
            control="block"
          >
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

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validatePolicyUrl(value: string) {
  if (value.length > POLICY_URL_MAX_CHARS) {
    return `Shorten the link to ${POLICY_URL_MAX_CHARS} characters or fewer`;
  }

  return value === "" || isHttpsUrl(value) ? undefined : "Enter an https:// link";
}

const policyLinks = [
  {
    key: "termsUrl",
    label: "Event terms",
    description: "Opens in a new tab on public pages.",
    placeholder: "https://docs.example.com/terms",
  },
  {
    key: "privacyUrl",
    label: "Privacy policy",
    description: "Opens in a new tab on public pages.",
    placeholder: "https://docs.example.com/privacy",
  },
  {
    key: "refundPolicyUrl",
    label: "Refund policy",
    description: "Opens in a new tab on public pages and beside the price at checkout.",
    placeholder: "https://docs.example.com/refunds",
  },
] as const;

export function OrgPolicySettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  return (
    <OrgSettingsPage
      title="Policy links"
      description="Policy links shown on public pages. Leave a link blank to hide it."
      isAdmin={isAdmin}
    >
      <SettingsSection title="Links">
        <SettingsGroup>
          {policyLinks.map((link) => (
            <SettingsRow
              key={link.key}
              label={link.label}
              htmlFor={`policy-${link.key}`}
              description={link.description}
            >
              <AutoSaveInput
                id={`policy-${link.key}`}
                type="url"
                placeholder={link.placeholder}
                value={org[link.key] ?? ""}
                disabled={!isAdmin}
                validate={validatePolicyUrl}
                errorLabel={`Could not save the ${link.label.toLowerCase()} link`}
                onSave={(url) => update({ [link.key]: url || null })}
              />
            </SettingsRow>
          ))}
        </SettingsGroup>
      </SettingsSection>
    </OrgSettingsPage>
  );
}

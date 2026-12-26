import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Org } from "@/lib/use-org";
import { AutoSaveInput } from "@/components/settings/auto-save-controls";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-layout";
import { OrgSettingsPage } from "@/features/organization/org-settings-page";
import { POLICY_URL_FIELDS, POLICY_URL_LABELS, policyUrlSchema } from "@/shared/organizations";
import type { PolicyUrlField } from "@/shared/organizations";
import { OrganizationLinksSection } from "@/features/organization/organization-links-section";
import { schemaValidator } from "@/lib/schema-validator";

const POLICY_URL_PLACEHOLDERS: Record<PolicyUrlField, string> = {
  termsUrl: "https://docs.example.com/terms",
  privacyUrl: "https://docs.example.com/privacy",
  refundPolicyUrl: "https://docs.example.com/refunds",
};

const policyLinks = POLICY_URL_FIELDS.map((key) => ({
  key,
  label: POLICY_URL_LABELS[key],
  placeholder: POLICY_URL_PLACEHOLDERS[key],
  validate: schemaValidator(policyUrlSchema(key)),
}));

/** Organisation settings for public Organisation links and the three policy URL fields, editable only for Admins. */
export function OrgLinkSettings({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  return (
    <OrgSettingsPage
      title="Links"
      description="Organisation links and policy links shown on public pages."
      isAdmin={isAdmin}
    >
      <OrganizationLinksSection links={org.links} isAdmin={isAdmin} />

      <SettingsSection title="Policies">
        <SettingsGroup>
          {policyLinks.map((link) => (
            <SettingsRow key={link.key} label={link.label} htmlFor={`link-${link.key}`}>
              <AutoSaveInput
                id={`link-${link.key}`}
                type="url"
                placeholder={link.placeholder}
                value={org[link.key] ?? ""}
                disabled={!isAdmin}
                validate={link.validate}
                errorLabel={`Could not save the ${link.label.toLowerCase()} link. Try again.`}
                onSave={(url) => update({ [link.key]: url || null })}
              />
            </SettingsRow>
          ))}
        </SettingsGroup>
      </SettingsSection>
    </OrgSettingsPage>
  );
}

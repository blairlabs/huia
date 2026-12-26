import { DEFAULT_ACCENT_COLOR } from "@/shared/design-colors";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Org } from "@/lib/use-org";
import { AutoSaveColor } from "@/components/settings/auto-save-controls";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/settings-layout";
import { LogoUpload } from "@/features/organization/logo-upload";
import { AccentPreview } from "@/features/organization/accent-preview";
import { OrgSettingsPage } from "@/features/organization/org-settings-page";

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

import { useMemo } from "react";
import { useSelector } from "@tanstack/react-form";
import type { Id } from "@/convex/_generated/dataModel";
import { withForm } from "@/components/forms/form";
import { FloatingFormSubmit } from "@/components/forms/floating-form-submit";
import { hasUnsavedChanges } from "@/hooks/use-synced-form";
import { badgeConfigIssuesByPath } from "@/shared/badge-config";
import { DEFAULT_BADGE_CONFIG } from "@/features/badges/badge-types";
import type {
  ParticipantField,
  BadgesFormApi,
  SponsorLogo,
} from "@/features/badges/badges-form-props";
import { SettingsGroup, SettingsSection } from "@/components/settings/settings-layout";
import { BadgeLayoutSection } from "@/features/badges/badge-layout-section";
import { BadgeLinesSection } from "@/features/badges/badge-lines-section";
import { OrgLogoRows, SponsorLogoRows } from "@/features/badges/logo-settings-rows";
import { AccentColourRows } from "@/features/badges/accent-colour-rows";

/**
 * Form for editing an Event Badge Template across layout, text lines, logos, and accent colour, with save and undo controls.
 */
export const BadgesCustomizer = withForm({
  defaultValues: DEFAULT_BADGE_CONFIG,
  props: {
    // SAFETY: The route always supplies the real id; withForm needs a typed placeholder before that.
    // eslint-disable-next-line typescript/no-unsafe-type-assertion -- withForm needs a typed default before the route provides the id.
    eventId: "" as Id<"events">,
    // SAFETY: The route always supplies the real fields; withForm needs a typed placeholder before that.
    fields: [] as ParticipantField[],
    // SAFETY: The route always supplies the real sponsor logos; withForm needs a typed placeholder before that.
    sponsorLogos: [] as SponsorLogo[],
    templateSaved: false,
    orgAccentColor: "",
    restoreValues: DEFAULT_BADGE_CONFIG,
  },
  render: function BadgesCustomizerForm({
    form,
    eventId,
    fields,
    sponsorLogos,
    templateSaved,
    orgAccentColor,
    restoreValues,
  }) {
    const config = useSelector(form.store, (state) => state.values);
    const issues = useMemo(() => badgeConfigIssuesByPath(config), [config]);
    const fieldIssue = (path: string) => issues.get(path);
    const hasIssue = (path: string) => issues.has(path);
    const validation = { fieldIssue, hasIssue };
    // SAFETY: withForm's generic form type is structurally this narrower API.
    // eslint-disable-next-line typescript/no-unsafe-type-assertion -- withForm's generic form type is structurally this narrower API.
    const formApi = form as BadgesFormApi;

    return (
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <div className="flex flex-col gap-10">
            <BadgeLayoutSection config={config} form={formApi} {...validation} />
            <BadgeLinesSection config={config} form={formApi} fields={fields} {...validation} />
            <SettingsSection title="Branding">
              <SettingsGroup>
                <OrgLogoRows config={config} form={formApi} {...validation} />
                <SponsorLogoRows
                  config={config}
                  form={formApi}
                  eventId={eventId}
                  sponsorLogos={sponsorLogos}
                  templateSaved={templateSaved}
                  {...validation}
                />
                <AccentColourRows
                  config={config}
                  form={formApi}
                  orgAccentColor={orgAccentColor}
                  {...validation}
                />
              </SettingsGroup>
            </SettingsSection>

            <form.Subscribe
              selector={(state) => ({
                isSubmitting: state.isSubmitting,
                hasChanges: hasUnsavedChanges(state),
              })}
            >
              {({ isSubmitting, hasChanges }) => (
                <FloatingFormSubmit
                  dirty={hasChanges}
                  isSubmitting={isSubmitting}
                  label="Save template"
                  pendingLabel="Saving…"
                  restoreLabel="Undo changes"
                  onRestore={() => form.reset(restoreValues)}
                />
              )}
            </form.Subscribe>
          </div>
        </form.AppForm>
      </form>
    );
  },
});

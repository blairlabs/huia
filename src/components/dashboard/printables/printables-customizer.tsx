import { useMemo } from "react";
import { useStore } from "@tanstack/react-form";
import type { Id } from "@/convex/_generated/dataModel";
import { Stack } from "@/components/layout";
import { withForm } from "@/components/forms/form";
import { FloatingFormSubmit } from "@/components/forms/floating-form-submit";
import { hasUnsavedChanges } from "@/hooks/use-synced-form";
import { badgeConfigIssuesByPath } from "@/convex/lib/badge_config";
import { DEFAULT_BADGE_CONFIG } from "./types";
import type { BadgeConfig } from "./types";
import type { ParticipantField, PrintablesFormApi, SponsorLogo } from "./printables-form-props";
import { SheetSettingsCard } from "./sheet-settings-card";
import { BadgeDimensionsCard } from "./badge-dimensions-card";
import { BadgeLinesCard } from "./badge-lines-card";
import { OrgLogoSettingsCard, SponsorLogosSettingsCard } from "./logo-settings-card";
import { AccentCard } from "./accent-card";
import { CutGuidesCard } from "./cut-guides-card";

export const PrintablesCustomizer = withForm({
  defaultValues: DEFAULT_BADGE_CONFIG,
  props: {
    eventId: "" as Id<"events">,
    fields: [] as ParticipantField[],
    sponsorLogos: [] as SponsorLogo[],
    templateSaved: false,
    orgAccentColor: "",
    orgSlug: "",
    restoreValues: DEFAULT_BADGE_CONFIG as BadgeConfig,
  },
  render: function PrintablesCustomizerForm({
    form,
    eventId,
    fields,
    sponsorLogos,
    templateSaved,
    orgAccentColor,
    orgSlug,
    restoreValues,
  }) {
    const config = useStore(form.store, (state) => state.values);
    const issues = useMemo(() => badgeConfigIssuesByPath(config), [config]);
    const fieldIssue = (path: string) => issues.get(path);
    const hasIssue = (path: string) => issues.has(path);
    const validation = { fieldIssue, hasIssue };
    const formApi = form as unknown as PrintablesFormApi;

    return (
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <Stack gap={6}>
            <SheetSettingsCard config={config} form={formApi} {...validation} />
            <BadgeDimensionsCard config={config} form={formApi} {...validation} />
            <BadgeLinesCard config={config} form={formApi} fields={fields} {...validation} />
            <OrgLogoSettingsCard config={config} form={formApi} orgSlug={orgSlug} {...validation} />
            <SponsorLogosSettingsCard
              config={config}
              form={formApi}
              eventId={eventId}
              sponsorLogos={sponsorLogos}
              templateSaved={templateSaved}
              {...validation}
            />
            <AccentCard
              config={config}
              form={formApi}
              orgAccentColor={orgAccentColor}
              {...validation}
            />
            <CutGuidesCard config={config} form={formApi} {...validation} />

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
          </Stack>
        </form.AppForm>
      </form>
    );
  },
});

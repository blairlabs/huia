import { useMemo } from "react";
import { useSelector } from "@tanstack/react-form";
import type { Id } from "@/convex/_generated/dataModel";
import { Stack } from "@/components/layout";
import { withForm } from "@/components/forms/form";
import { FloatingFormSubmit } from "@/components/forms/floating-form-submit";
import { hasUnsavedChanges } from "@/hooks/use-synced-form";
import { badgeConfigIssuesByPath } from "@/shared/badge-config";
import { DEFAULT_BADGE_CONFIG } from "@/features/printables/printable-types";
import type {
  ParticipantField,
  PrintablesFormApi,
  SponsorLogo,
} from "@/features/printables/printables-form-props";
import { SheetSettingsCard } from "@/features/printables/sheet-settings-card";
import { BadgeDimensionsCard } from "@/features/printables/badge-dimensions-card";
import { BadgeLinesCard } from "@/features/printables/badge-lines-card";
import {
  OrgLogoSettingsCard,
  SponsorLogosSettingsCard,
} from "@/features/printables/logo-settings-card";
import { AccentCard } from "@/features/printables/accent-card";
import { CutGuidesCard } from "@/features/printables/cut-guides-card";
import { FlagCard } from "@/features/printables/flag-card";

export const PrintablesCustomizer = withForm({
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
  render: function PrintablesCustomizerForm({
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
    const formApi = form as PrintablesFormApi;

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
            <FlagCard config={config} form={formApi} fields={fields} {...validation} />
            <OrgLogoSettingsCard config={config} form={formApi} {...validation} />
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

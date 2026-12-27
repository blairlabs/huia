import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { Effect, Result } from "effect";
import { notFound } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-form";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { toast, toastError } from "@/lib/toast";
import { runClientEffect } from "@/lib/run-client-effect";
import { FileCheckIcon, PrinterIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PageLoading } from "@/components/page-loading";
import { SettingsGroup, SettingsSection } from "@/components/settings/settings-layout";
import { ContentPage } from "@/components/content-page";
import { Text } from "@/components/text";
import { FIRST_TABLE_PAGE, participantsListQuery } from "@/features/events/event-table-queries";
import { BadgesCustomizer } from "@/features/badges/badges-customizer";
import { generatePdfJob } from "@/features/pdf-generation/generate-pdf-job";
import { normalizeBadgeExportConfig } from "@/features/badges/export-config";
import { printPdfBlob } from "@/lib/print-pdf";
import { savedBadgeConfig, testSheetParticipants } from "@/features/badges/badge-print-output";
import { useBadgePrint } from "@/features/badges/use-badge-print";
import { PreviewParticipantPicker } from "@/features/badges/preview-participant-picker";
import { useRasterizedLogos } from "@/features/badges/use-rasterized-logos";
import type { BadgeBranding, BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";
import { DEFAULT_LINE_TEXT_COLOR } from "@/features/badges/badge-layout";
import { badgeBrandingFor } from "@/features/badges/badge-branding";
import { resolveParticipant, templateToConfig } from "@/features/badges/badge-template-config";
import { badgeConfigSchema, firstBadgeConfigError } from "@/shared/badge-config";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import { useAppForm } from "@/components/forms/form";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import type { OrgDoc } from "@/lib/convex-queries";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { asId } from "@/shared/ids";
import { countRegistrations } from "@/shared/seats";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import { parseValidated } from "@/lib/schema-validator";

const BadgePreview = lazy(() =>
  import("@/features/badges/badge-preview").then((m) => ({
    default: m.BadgePreview,
  })),
);

type Template = FunctionReturnType<typeof api.badges.getTemplate>;

/**
 * Page for editing and printing the selected Event's Badge Template.
 */
export function BadgesPage() {
  const { eventId, event } = useEvent();
  const { org } = useOrg();
  const { data: template } = useQuery(convexQuery(api.badges.getTemplate, { eventId }));

  const { data: registrations } = useQuery(participantsListQuery(eventId, FIRST_TABLE_PAGE));

  const { data: fields } = useQuery(
    convexQuery(api.participantFields.listForParticipantTable, { eventId }),
  );

  if (event === null || org === null) throw notFound();

  if (
    event === undefined ||
    org === undefined ||
    template === undefined ||
    registrations === undefined ||
    fields === undefined
  ) {
    return <PageLoading label="Loading badges" />;
  }

  return (
    <BadgesEditor
      eventId={eventId}
      org={org}
      template={template}
      registrations={registrations.page}
      participantCount={countRegistrations(event)}
      fields={fields}
    />
  );
}

function BadgesEditor({
  eventId,
  org,
  template,
  registrations,
  participantCount,
  fields,
}: {
  eventId: Id<"events">;
  org: OrgDoc;
  template: Template;
  registrations: Registration[];
  participantCount: number;
  fields: ParticipantField[];
}) {
  const saveTemplate = useMutation(api.badges.saveTemplate);
  const savedConfig = useMemo(() => savedBadgeConfig(template), [template]);

  const [opened, setOpened] = useState(savedConfig);

  const form = useAppForm({
    defaultValues: opened,
    validators: { onSubmit: badgeConfigSchema },
    onSubmit: async () => {
      try {
        if (await saveAndGetConfig()) toast.success("Template saved");
      } catch (cause) {
        toastError(cause, "Could not save template. Try again.");
      }
    },
  });

  async function saveAndGetConfig(): Promise<boolean> {
    const value = form.state.values;
    parseValidated(badgeConfigSchema, value);
    const saved = await saveTemplate({ eventId, ...value, opened });

    if (!saved) return false;
    const config = templateToConfig(saved);
    setOpened(config);
    resetIfUnedited(form, value, config);

    return true;
  }

  const edited = useSelector(form.store, (state) => !state.isDefaultValue);

  useSyncedForm(form, `${template?.updatedAt} ${edited}`, eventId, () => {
    setOpened(savedConfig);

    return savedConfig;
  });

  const { printBadges, batchOutput } = useBadgePrint();
  const testSheetTask = useExclusiveTask<{ kind: "printing-test-sheet" }>();
  const printingTestSheet = testSheetTask.state.kind === "printing-test-sheet";
  const busy = printingTestSheet || batchOutput !== null;

  const participants = useMemo(
    () => registrations.map((reg) => resolveParticipant(reg, fields)),
    [registrations, fields],
  );

  const [pickedParticipant, setPickedParticipant] = useState<BadgeParticipant | null>(null);

  const { data: livePicked } = useQuery(
    convexQuery(
      api.registrations.badgesByRegistrationIds,
      pickedParticipant
        ? { eventId, registrationIds: [asId<"registrations">(pickedParticipant.id)] }
        : "skip",
    ),
  );

  const previewParticipant = useMemo(() => {
    if (participants.length === 0) return undefined;

    if (livePicked === undefined) return pickedParticipant ?? participants[0];

    const [registration] = livePicked;

    return registration ? resolveParticipant(registration, fields) : participants[0];
  }, [participants, livePicked, pickedParticipant, fields]);

  const rawSponsorLogoUrls = useMemo(
    () => template?.sponsorLogos.map((logo) => logo.url) ?? [],
    [template],
  );

  const logos = useRasterizedLogos(org.logoUrl, rawSponsorLogoUrls);

  const brandingFor = useCallback(
    (cfg: BadgeConfig): BadgeBranding => badgeBrandingFor(cfg, org.accentColor, logos),
    [org.accentColor, logos],
  );

  const draftConfig = useSelector(form.store, (state) => state.values);
  const draftError = useMemo(() => firstBadgeConfigError(draftConfig), [draftConfig]);

  async function printTestSheet() {
    const draft = form.state.values;
    const error = firstBadgeConfigError(draft);

    if (error) {
      toast.error(error);

      return;
    }

    const config = normalizeBadgeExportConfig(draft);

    await testSheetTask.run({ kind: "printing-test-sheet" }, async () => {
      try {
        const printed = await runClientEffect(
          Effect.suspend(() =>
            generatePdfJob({
              kind: "badges",
              props: {
                participants: testSheetParticipants(config, participants),
                branding: brandingFor(config),
                config,
              },
            }),
          ).pipe(Effect.flatMap(printPdfBlob)),
        );

        if (Result.isFailure(printed)) toast.error("Could not print test sheet. Try again.");
      } catch {
        toast.error("Could not print test sheet. Try again.");
      }
    });
  }

  return (
    <ContentPage
      title="Badges"
      description={
        <Text variant="muted">Design the badge template for this event's participants.</Text>
      }
    >
      <div className="grid items-start gap-10 lg:grid-cols-[1fr_22rem] lg:gap-8">
        <div className="min-w-0">
          <BadgesCustomizer
            form={form}
            eventId={eventId}
            fields={fields}
            sponsorLogos={template?.sponsorLogos ?? []}
            templateSaved={template !== null}
            orgAccentColor={org.accentColor ?? DEFAULT_LINE_TEXT_COLOR}
            restoreValues={savedConfig}
          />
          <form.Subscribe selector={(state) => !state.isDefaultValue}>
            {(hasChanges) => (
              <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />
            )}
          </form.Subscribe>
        </div>

        <div className="flex flex-col gap-10 lg:sticky lg:top-6">
          <SettingsSection title="Preview">
            <SettingsGroup>
              <div className="flex flex-col gap-4 p-4">
                <PreviewParticipantPicker
                  eventId={eventId}
                  fields={fields}
                  participants={participants}
                  value={previewParticipant}
                  onChange={setPickedParticipant}
                />
                <form.Subscribe selector={(state) => state.values}>
                  {(liveConfig) => (
                    <Suspense
                      fallback={
                        <div className="mx-auto flex aspect-[110/150] w-full max-w-sm items-center justify-center">
                          <Spinner className="delayed-reveal size-4 text-muted-foreground motion-reduce:animate-none" />
                        </div>
                      }
                    >
                      <BadgePreview
                        branding={brandingFor(liveConfig)}
                        config={liveConfig}
                        participant={previewParticipant}
                      />
                    </Suspense>
                  )}
                </form.Subscribe>
              </div>
            </SettingsGroup>
          </SettingsSection>

          <SettingsSection title="Print">
            <SettingsGroup>
              <div className="flex flex-col gap-3 p-4">
                {draftError ? <Alert variant="error">{draftError}</Alert> : null}
                <Button
                  variant="outline"
                  onClick={() => void printTestSheet()}
                  disabled={busy || draftError !== null}
                >
                  <FileCheckIcon />
                  {printingTestSheet ? "Printing…" : "Print test sheet"}
                </Button>
                <Button
                  onClick={() => void printBadges({ kind: "all" }, "print")}
                  disabled={busy || participantCount === 0}
                >
                  <PrinterIcon />
                  {batchOutput === "print" ? "Printing…" : `Print all badges (${participantCount})`}
                </Button>
              </div>
            </SettingsGroup>
          </SettingsSection>
        </div>
      </div>
    </ContentPage>
  );
}

import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { useSelector } from "@tanstack/react-form";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { toast, toastError } from "@/lib/toast";
import { FileCheckIcon, PrinterIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { BadgesSkeleton } from "@/features/badges/badges-skeleton";
import { BadgesCustomizer } from "@/features/badges/badges-customizer";
import { generateBadgePdfBlob } from "@/features/badges/pdf/generate-pdf";
import { normalizeBadgeExportConfig } from "@/features/badges/export-config";
import { printPdfBlob } from "@/features/badges/print-pdf";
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
import { asId } from "@/lib/ids";
import { countRegistrations } from "@/shared/seats";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";

const BadgePreview = lazy(() =>
  import("@/features/badges/badge-preview").then((m) => ({
    default: m.BadgePreview,
  })),
);

type Template = FunctionReturnType<typeof api.badges.getTemplate>;

export function BadgesPage() {
  const { eventId, event } = useEvent();
  const { org } = useOrg();
  const { data: template } = useQuery(convexQuery(api.badges.getTemplate, { eventId }));

  const { data: registrations } = useQuery({
    ...convexQuery(api.registrations.listPage, {
      eventId,
      sort: "registered",
      order: "desc",
      paginationOpts: { numItems: TABLE_PAGE_SIZE, cursor: null },
    }),
    gcTime: 0,
  });

  const { data: fields } = useQuery(
    convexQuery(api.participantFields.listForParticipantTable, { eventId }),
  );

  if (
    event == null ||
    org == null ||
    template === undefined ||
    registrations === undefined ||
    fields === undefined
  ) {
    return <BadgesSkeleton />;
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

  const form = useAppForm({
    defaultValues: savedConfig,
    validators: { onSubmit: badgeConfigSchema },
    onSubmit: async () => {
      try {
        if (await saveAndGetConfig()) toast.success("Template saved");
      } catch (err) {
        toastError(err, "Could not save template");
      }
    },
  });

  async function saveAndGetConfig(): Promise<boolean> {
    const value = form.state.values;
    badgeConfigSchema.parse(value);
    const saved = await saveTemplate({ eventId, ...value });

    if (!saved) return false;
    resetIfUnedited(form, value, templateToConfig(saved));

    return true;
  }

  useSyncedForm(form, template?.updatedAt, eventId, () => savedConfig);

  const { printBadges, batchOutput } = useBadgePrint();
  const recordBadgeBatch = useMutation(api.badges.recordBadgeBatch);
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
        const sheet = testSheetParticipants(config, participants);

        const blob = await generateBadgePdfBlob({
          participants: sheet,
          branding: brandingFor(config),
          config,
        });

        await recordBadgeBatch({
          eventId,
          output: "test",
          auditBatchId: crypto.randomUUID(),
          registrationIds: sheet.flatMap((participant) =>
            participant ? [asId<"registrations">(participant.id)] : [],
          ),
        });
        printPdfBlob(blob);
      } catch (err) {
        toastError(err, "Could not print test sheet");
      }
    });
  }

  return (
    <SettingsPage
      title="Badges"
      description="Design the badge template for this event's participants."
      autoSave={false}
      className="max-w-none"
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
                        <div className="flex justify-center py-8">
                          <Spinner />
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

          <SettingsSection
            title="Print"
            description="A test sheet uses your current edits. All badges use the saved badge template."
          >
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
    </SettingsPage>
  );
}

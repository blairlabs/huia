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
import { Card, CardPanel, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { PrintablesSkeleton } from "@/features/printables/printables-skeleton";
import { PrintablesCustomizer } from "@/features/printables/printables-customizer";
import { generateBadgePdfBlob } from "@/features/printables/pdf/generate-pdf";
import { normalizeBadgeExportConfig } from "@/features/printables/export-config";
import { printPdfBlob } from "@/features/printables/print-pdf";
import { savedBadgeConfig, testSheetParticipants } from "@/features/printables/badge-print-output";
import { useBadgePrint } from "@/features/printables/use-badge-print";
import { PreviewParticipantPicker } from "@/features/printables/preview-participant-picker";
import { useRasterizedLogos } from "@/features/printables/use-rasterized-logos";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import { DEFAULT_LINE_TEXT_COLOR } from "@/features/printables/badge-layout";
import { badgeBrandingFor } from "@/features/printables/badge-branding";
import { resolveParticipant, templateToConfig } from "@/features/printables/badge-template-config";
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
  import("@/features/printables/badge-preview").then((m) => ({
    default: m.BadgePreview,
  })),
);

type Template = FunctionReturnType<typeof api.printables.getTemplate>;

export function PrintablesPage() {
  const { eventId, event } = useEvent();
  const { org } = useOrg();
  const { data: template } = useQuery(convexQuery(api.printables.getTemplate, { eventId }));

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
    return <PrintablesSkeleton />;
  }

  return (
    <PrintablesEditor
      eventId={eventId}
      org={org}
      template={template}
      registrations={registrations.page}
      participantCount={countRegistrations(event)}
      fields={fields}
    />
  );
}

function PrintablesEditor({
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
  const saveTemplate = useMutation(api.printables.saveTemplate);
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
      api.registrations.exportByIds,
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
        const blob = await generateBadgePdfBlob({
          participants: testSheetParticipants(config, participants),
          branding: brandingFor(config),
          config,
        });

        printPdfBlob(blob);
      } catch (err) {
        toastError(err, "Could not print test sheet");
      }
    });
  }

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Printables</Text>
        <Text variant="muted">Design the Badge Template for this Event&apos;s Participants.</Text>
      </Stack>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <Stack gap={6} className="min-w-0">
          <PrintablesCustomizer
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
        </Stack>

        <Stack gap={6} className="lg:sticky lg:top-6 self-start">
          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
            </CardHeader>
            <CardPanel className="flex flex-col gap-4">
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
            </CardPanel>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Print</CardTitle>
              <CardDescription>
                A test sheet uses your current edits. All badges use the saved Badge Template.
              </CardDescription>
            </CardHeader>
            <CardPanel className="flex flex-col gap-3">
              {draftError ? <Alert variant="error">{draftError}</Alert> : null}
              <Button
                variant="outline"
                onClick={() => void printTestSheet()}
                disabled={busy || draftError !== null}
              >
                <FileCheckIcon size={16} />
                {printingTestSheet ? "Printing…" : "Print test sheet"}
              </Button>
              <Button
                onClick={() => void printBadges({ kind: "all" }, "print")}
                disabled={busy || participantCount === 0}
              >
                <PrinterIcon size={16} />
                {batchOutput === "print" ? "Printing…" : `Print all badges (${participantCount})`}
              </Button>
            </CardPanel>
          </Card>
        </Stack>
      </div>
    </Stack>
  );
}

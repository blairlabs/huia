import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSelector } from "@tanstack/react-form";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon, PrinterIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { asId } from "@/lib/ids";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { PrintablesSkeleton } from "@/components/dashboard/skeletons";
import { ParticipantPicker } from "@/components/dashboard/printables/participant-picker";
import { PrintablesCustomizer } from "@/components/dashboard/printables/printables-customizer";
import { generateBadgePdfBlob } from "@/components/dashboard/printables/generate-pdf";
import { useRasterizedLogos } from "@/components/dashboard/printables/use-rasterized-logos";
import { DEFAULT_BADGE_CONFIG } from "@/components/dashboard/printables/types";
import type { BadgeBranding, BadgeConfig } from "@/components/dashboard/printables/types";
import { DEFAULT_LINE_TEXT_COLOR } from "@/components/dashboard/printables/badge-layout";
import { resolveParticipant, templateToConfig } from "@/components/dashboard/printables/utils";
import { badgeConfigSchema, firstBadgeConfigError } from "@/convex/lib/badge_config";
import { useAppForm } from "@/components/forms/form";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { toastError } from "@/lib/toast";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

// Lazy-load the preview so `@react-pdf/renderer` + embedded fonts stay out of
// the route's initial bundle and load after first paint.
const BadgePreview = lazy(() =>
  import("@/components/dashboard/printables/badge-preview").then((m) => ({
    default: m.BadgePreview,
  })),
);

const searchSchema = z.object({
  ids: z.string().optional(),
});

export const Route = createFileRoute("/dashboard/events/$event/printables")({
  validateSearch: searchSchema,
  component: Printables,
});

type EventDoc = NonNullable<FunctionReturnType<typeof api.events.getById>>;

type OrgDoc = NonNullable<FunctionReturnType<typeof api.organizations.get>>;

type Template = FunctionReturnType<typeof api.printables.getTemplate>;

type Registration = FunctionReturnType<typeof api.registrations.listForEvent>["rows"][number];

type ParticipantField = FunctionReturnType<
  typeof api.participantFields.listForParticipantTable
>[number];

function slugifyFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "") || "badges"
  );
}

function initialSelection(
  registrations: Registration[],
  ids: string | undefined,
): Set<Id<"registrations">> {
  const preselected = ids
    ?.split(",")
    .filter(Boolean)
    .map((id) => asId<"registrations">(id));

  const valid = new Set(registrations.map((r) => r._id));

  const initial =
    preselected && preselected.length > 0
      ? preselected.filter((id) => valid.has(id))
      : registrations.map((r) => r._id);

  return new Set(initial);
}

function savedTemplateConfig(template: Template): BadgeConfig {
  return template ? templateToConfig(template) : DEFAULT_BADGE_CONFIG;
}

function printPdfBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.src = url;
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      iframe.remove();
    }, 1000);
  };

  iframe.addEventListener(
    "load",
    () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      cleanup();
    },
    { once: true },
  );
}

function Printables() {
  const { ids } = Route.useSearch();
  const { eventId, event } = useEvent();
  const { org } = useOrg();
  const { data: template } = useQuery(convexQuery(api.printables.getTemplate, { eventId }));

  const { data: registrations } = useQuery(
    convexQuery(api.registrations.listForEvent, { eventId }),
  );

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
      event={event}
      org={org}
      template={template}
      registrations={registrations.rows}
      fields={fields}
      ids={ids}
    />
  );
}

function PrintablesEditor({
  eventId,
  event,
  org,
  template,
  registrations,
  fields,
  ids,
}: {
  eventId: Id<"events">;
  event: EventDoc;
  org: OrgDoc;
  template: Template;
  registrations: Registration[];
  fields: ParticipantField[];
  ids: string | undefined;
}) {
  const saveTemplate = useMutation(api.printables.saveTemplate);
  const savedConfig = useMemo(() => savedTemplateConfig(template), [template]);

  const form = useAppForm({
    // The saved template is already loaded, so seed the draft synchronously.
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

  // Persist the current draft and adopt server-normalised values (rounded
  // dimensions, lowercased hex, pruned field ids) unless the user kept editing
  // mid-save. Export/print intentionally use the live draft as WYSIWYG — they do
  // not re-run normalizeBadgeConfig, so unsaved rounding/trim differences can
  // appear until the user saves.
  async function saveAndGetConfig(): Promise<boolean> {
    const value = form.state.values;
    badgeConfigSchema.parse(value);
    const saved = await saveTemplate({ eventId, ...value });

    if (!saved) return false;
    resetIfUnedited(form, value, templateToConfig(saved));

    return true;
  }

  // Pull server-normalised values back into the draft once the user has no
  // unsaved edits.
  useSyncedForm(form, template?.updatedAt, eventId, () => savedConfig);

  // Keep the persisted config around for undo. Preview and export both read the
  // live draft (WYSIWYG); only preview freezes badge dimensions while size is invalid.
  const [selected, setSelected] = useState<Set<Id<"registrations">>>(() =>
    initialSelection(registrations, ids),
  );

  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);

  // The PDF renderer only embeds JPEG/PNG/SVG, so rasterise the (possibly WebP)
  // logos to PNG before they reach the badge document.
  const rawSponsorLogoUrls = useMemo(
    () => template?.sponsorLogos.map((logo) => logo.url) ?? [],
    [template],
  );

  const logos = useRasterizedLogos(org.logoUrl, rawSponsorLogoUrls);

  // Build branding for a given config: only the accent colour depends on the
  // config; sponsor/org logos come from the (separately managed) template.
  const brandingFor = useCallback(
    (cfg: BadgeConfig): BadgeBranding => ({
      accentColor: !cfg.accentEnabled
        ? undefined
        : cfg.accentColorSource === "custom"
          ? (cfg.accentColorOverride ?? org.accentColor ?? DEFAULT_LINE_TEXT_COLOR)
          : (org.accentColor ?? DEFAULT_LINE_TEXT_COLOR),
      logoUrl: logos.orgLogoUrl,
      sponsorLogoUrls: cfg.showSponsorLogos ? logos.sponsorLogoUrls : [],
    }),
    [org.accentColor, logos],
  );

  const selectedRegistrations = useMemo(
    () => registrations.filter((reg) => selected.has(reg._id)),
    [registrations, selected],
  );

  const draftConfig = useSelector(form.store, (state) => state.values);
  const draftError = useMemo(() => firstBadgeConfigError(draftConfig), [draftConfig]);

  const canGenerate = selectedRegistrations.length > 0 && draftError === null;

  async function exportConfig(action: "download" | "print", config: BadgeConfig) {
    if (selectedRegistrations.length === 0) return;
    const participants = selectedRegistrations.map((reg) => resolveParticipant(reg, fields));
    const setBusy = action === "download" ? setDownloading : setPrinting;
    setBusy(true);

    try {
      const blob = await generateBadgePdfBlob({
        participants,
        branding: brandingFor(config),
        config,
      });

      if (action === "download") {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${slugifyFilename(event.name)}-badges.pdf`;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        printPdfBlob(blob);
      }
    } catch (err) {
      toastError(
        err,
        action === "download" ? "Could not generate badges" : "Could not print badges",
      );
    } finally {
      setBusy(false);
    }
  }

  // Draft-as-WYSIWYG: validate the live form values, then pass them straight to
  // PDF generation without saving or client-side normalization.
  function requestExport(action: "download" | "print") {
    if (selectedRegistrations.length === 0) return;
    const error = firstBadgeConfigError(form.state.values);

    if (error) {
      toast.error(error);

      return;
    }

    void exportConfig(action, form.state.values);
  }

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Printables</Text>
        <Text variant="muted">Generate name badges for your participants.</Text>
      </Stack>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <Stack gap={6}>
          <ParticipantPicker
            registrations={registrations}
            selected={selected}
            onChange={setSelected}
          />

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
            <CardContent>
              {/* Live preview: subscribe to the draft here (not in the editor) so
                  only this card re-renders per keystroke. The renderer debounces
                  regeneration internally, so typing stays cheap. */}
              <form.Subscribe selector={(state) => state.values}>
                {(liveConfig) => (
                  <Suspense
                    fallback={
                      <div className="flex justify-center py-8">
                        <Spinner />
                      </div>
                    }
                  >
                    <BadgePreview branding={brandingFor(liveConfig)} config={liveConfig} />
                  </Suspense>
                )}
              </form.Subscribe>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Download</CardTitle>
              <CardDescription>Generate a print-ready PDF.</CardDescription>
            </CardHeader>
            <CardFooter className="flex-col items-stretch gap-3">
              {draftError && selectedRegistrations.length > 0 ? (
                <Text variant="muted" className="text-destructive text-sm">
                  {draftError}
                </Text>
              ) : null}
              <Row gap={2} className="w-full">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => requestExport("print")}
                  disabled={printing || downloading || !canGenerate}
                >
                  <HugeiconsIcon icon={PrinterIcon} size={16} />
                  {printing ? "Printing…" : "Print"}
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => requestExport("download")}
                  disabled={downloading || printing || !canGenerate}
                >
                  <HugeiconsIcon icon={Download04Icon} size={16} />
                  {downloading ? "Generating…" : "Download PDF"}
                </Button>
              </Row>
            </CardFooter>
          </Card>
        </Stack>
      </div>
    </Stack>
  );
}

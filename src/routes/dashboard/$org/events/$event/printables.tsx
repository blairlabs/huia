import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useStore } from "@tanstack/react-form";
import type { FunctionReturnType } from "convex/server";
import { z } from "zod";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { resolveParticipant, templateToConfig } from "@/components/dashboard/printables/utils";

// Lazy-load the preview so `@react-pdf/renderer` + embedded fonts stay out of
// the route's initial bundle and load after first paint.
const BadgePreview = lazy(() =>
  import("@/components/dashboard/printables/badge-preview").then((m) => ({
    default: m.BadgePreview,
  })),
);
import { useAppForm } from "@/components/forms/form";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { toastError } from "@/lib/toast";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

const searchSchema = z.object({
  ids: z.string().optional(),
});

export const Route = createFileRoute("/dashboard/$org/events/$event/printables")({
  validateSearch: searchSchema,
  component: Printables,
});

const DEFAULT_ACCENT = "#18181b";

type EventDoc = NonNullable<FunctionReturnType<typeof api.events.getById>>;
type OrgDoc = NonNullable<FunctionReturnType<typeof api.organizations.getBySlug>>;
type Template = FunctionReturnType<typeof api.printables.getTemplate>;
type Registration = FunctionReturnType<typeof api.registrations.listForEvent>[number];
type ParticipantField = FunctionReturnType<
  typeof api.participantFields.listForParticipantTable
>[number];
type PendingExport = { action: "download" | "print"; config: BadgeConfig };

function slugifyFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "badges"
  );
}

function initialSelection(
  registrations: Registration[],
  ids: string | undefined,
): Set<Id<"registrations">> {
  const preselected = ids?.split(",").filter(Boolean) as Id<"registrations">[] | undefined;
  const valid = new Set(registrations.map((r) => r._id));
  const initial =
    preselected && preselected.length > 0
      ? preselected.filter((id) => valid.has(id))
      : registrations.map((r) => r._id);
  return new Set(initial);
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

  iframe.onload = () => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    cleanup();
  };
}

// fallow-ignore-next-line complexity
function Printables() {
  const { ids } = Route.useSearch();
  const { eventId, event } = useEvent();
  const { org } = useOrg();
  const template = useQuery(api.printables.getTemplate, { eventId });
  const registrations = useQuery(api.registrations.listForEvent, { eventId });
  const fields = useQuery(api.participantFields.listForParticipantTable, { eventId });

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
      registrations={registrations}
      fields={fields}
      ids={ids}
    />
  );
}

// fallow-ignore-next-line complexity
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

  const form = useAppForm({
    // The saved template is already loaded, so seed the draft synchronously.
    defaultValues: template ? templateToConfig(template) : DEFAULT_BADGE_CONFIG,
    onSubmit: async () => {
      try {
        if (await saveAndGetConfig()) toast.success("Template saved");
      } catch (err) {
        toastError(err, "Could not save template");
      }
    },
  });

  // Persist the current draft and adopt the values the server normalised (rounded
  // dimensions, lowercased hex, pruned field ids) unless the user kept editing
  // mid-save. Returns the saved config so callers can export exactly what was
  // persisted. (Hoisted, so `onSubmit` above can reference it.)
  async function saveAndGetConfig(): Promise<BadgeConfig | null> {
    const value = form.state.values;
    const saved = await saveTemplate({ eventId, ...value });
    if (!saved) return null;
    resetIfUnedited(form, value, templateToConfig(saved));
    return templateToConfig(saved);
  }

  // Pull server-normalised values back into the draft once the user has no
  // unsaved edits.
  useSyncedForm(form, template?.updatedAt, eventId, () =>
    template ? templateToConfig(template) : DEFAULT_BADGE_CONFIG,
  );

  // Exports reflect the *saved* template, so keep the persisted config separate
  // from the live draft that drives the preview.
  const savedConfig = useMemo(
    () => (template ? templateToConfig(template) : DEFAULT_BADGE_CONFIG),
    [template],
  );

  // Narrow subscription: flips only on first edit / after a save, so it never
  // re-renders the editor per keystroke the way subscribing to values would.
  const isDirty = useStore(form.store, (state) => state.isDirty);

  const [selected, setSelected] = useState<Set<Id<"registrations">>>(() =>
    initialSelection(registrations, ids),
  );
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [pendingExport, setPendingExport] = useState<PendingExport | null>(null);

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
      accentColor:
        cfg.accentMode === "none"
          ? undefined
          : cfg.accentMode === "custom"
            ? (cfg.accentColorOverride ?? org.accentColor ?? DEFAULT_ACCENT)
            : (org.accentColor ?? DEFAULT_ACCENT),
      logoUrl: logos.orgLogoUrl,
      sponsorLogoUrls: logos.sponsorLogoUrls,
    }),
    [org.accentColor, logos],
  );

  const selectedRegistrations = useMemo(
    () => registrations.filter((reg) => selected.has(reg._id)),
    [registrations, selected],
  );

  // A saved template is always size-valid (the mutation clamps dimensions), so
  // the only gate left is having someone to print for.
  const canGenerate = selectedRegistrations.length > 0;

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

  // Exports reflect the saved template; if the draft has unsaved edits, confirm
  // first via the dialog instead of silently exporting a stale design.
  function requestExport(action: "download" | "print") {
    if (!canGenerate) return;
    if (isDirty) {
      setPendingExport({ action, config: savedConfig });
      return;
    }
    void exportConfig(action, savedConfig);
  }

  async function handleSaveAndExport() {
    const pending = pendingExport;
    setPendingExport(null);
    if (!pending) return;
    try {
      const saved = await saveAndGetConfig();
      if (!saved) return;
      toast.success("Template saved");
      await exportConfig(pending.action, saved);
    } catch (err) {
      toastError(err, "Could not save template");
    }
  }

  function handleExportSaved() {
    const pending = pendingExport;
    setPendingExport(null);
    if (pending) void exportConfig(pending.action, pending.config);
  }

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Printables</Text>
        <Text variant="muted">Generate name badges for your participants.</Text>
      </Stack>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <Stack gap={6}>
          <PrintablesCustomizer
            form={form}
            eventId={eventId}
            fields={fields}
            sponsorLogos={template?.sponsorLogos ?? []}
            templateSaved={template !== null}
            orgAccentColor={org.accentColor ?? DEFAULT_ACCENT}
          />

          <ParticipantPicker
            registrations={registrations}
            selected={selected}
            onChange={setSelected}
          />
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
            <CardFooter>
              <Row gap={2} className="w-full">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => requestExport("print")}
                  disabled={printing || downloading || !canGenerate}
                >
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

      <AlertDialog
        open={pendingExport !== null}
        onOpenChange={(open) => {
          if (!open) setPendingExport(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unsaved changes</AlertDialogTitle>
            <AlertDialogDescription>
              Your changes haven&apos;t been saved. The PDF uses the last saved template — save
              first to include your latest edits.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="outline" onClick={handleExportSaved}>
              Export saved version
            </AlertDialogAction>
            <AlertDialogAction onClick={handleSaveAndExport}>Save &amp; export</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Stack>
  );
}

import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useStore } from "@tanstack/react-form";
import type { FunctionReturnType } from "convex/server";
import { pdf } from "@react-pdf/renderer";
import { z } from "zod";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download04Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { PrintablesSkeleton } from "@/components/dashboard/skeletons";
import { BadgePreview } from "@/components/dashboard/printables/badge-preview";
import {
  BadgeSheetDocument,
  badgesPerSheet,
} from "@/components/dashboard/printables/badge-document";
import { ParticipantPicker } from "@/components/dashboard/printables/participant-picker";
import { PrintablesCustomizer } from "@/components/dashboard/printables/printables-customizer";
import { useRasterizedLogos } from "@/components/dashboard/printables/use-rasterized-logos";
import { DEFAULT_BADGE_CONFIG, isBadgeSizeValid } from "@/components/dashboard/printables/types";
import type { BadgeBranding } from "@/components/dashboard/printables/types";
import {
  FALLBACK_PARTICIPANT,
  resolveParticipant,
  templateToConfig,
} from "@/components/dashboard/printables/utils";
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

  const fallback = () => {
    window.open(url, "_blank", "noopener,noreferrer");
    toast.info("Opened the PDF in a new tab. Print it from the PDF viewer.");
  };
  const cleanup = () => {
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      iframe.remove();
    }, 1000);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      fallback();
    } finally {
      cleanup();
    }
  };
  window.setTimeout(() => {
    if (iframe.contentWindow) return;
    fallback();
    cleanup();
  }, 3000);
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
    onSubmit: async ({ value }) => {
      try {
        const saved = await saveTemplate({ eventId, ...value });
        // Adopt the values the server persisted (rounded dimensions, lowercased
        // hex, pruned field ids) unless the user kept editing mid-save.
        if (saved) resetIfUnedited(form, value, templateToConfig(saved));
        toast.success("Template saved");
      } catch (err) {
        toastError(err, "Could not save template");
      }
    },
  });

  // Pull server-normalised values back into the draft once the user has no
  // unsaved edits.
  useSyncedForm(form, template?.updatedAt, eventId, () =>
    template ? templateToConfig(template) : DEFAULT_BADGE_CONFIG,
  );

  const config = useStore(form.store, (state) => state.values);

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

  const accentColor =
    config.accentMode === "none"
      ? undefined
      : config.accentMode === "custom"
        ? (config.accentColorOverride ?? org.accentColor ?? DEFAULT_ACCENT)
        : (org.accentColor ?? DEFAULT_ACCENT);

  const branding: BadgeBranding = {
    accentColor,
    logoUrl: logos.orgLogoUrl,
    sponsorLogoUrls: logos.sponsorLogoUrls,
  };

  const selectedRegistrations = registrations.filter((reg) => selected.has(reg._id));
  const exampleRegistration = selectedRegistrations[0] ?? registrations[0];
  const previewParticipant = exampleRegistration
    ? resolveParticipant(exampleRegistration, fields)
    : FALLBACK_PARTICIPANT;

  const perSheet = badgesPerSheet(config);
  const sheetCount = Math.max(1, Math.ceil(selectedRegistrations.length / perSheet));
  const sizeValid = isBadgeSizeValid(config);
  const canGenerate = selectedRegistrations.length > 0 && sizeValid;

  async function generatePdfBlob() {
    if (selectedRegistrations.length === 0 || !sizeValid) return;
    const participants = selectedRegistrations.map((reg) => resolveParticipant(reg, fields));
    return await pdf(
      <BadgeSheetDocument participants={participants} branding={branding} config={config} />,
    ).toBlob();
  }

  async function handleDownload() {
    if (!canGenerate) return;
    setDownloading(true);
    try {
      const blob = await generatePdfBlob();
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${slugifyFilename(event.name)}-badges.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toastError(err, "Could not generate badges");
    } finally {
      setDownloading(false);
    }
  }

  async function handlePrint() {
    if (!canGenerate) return;
    setPrinting(true);
    try {
      const blob = await generatePdfBlob();
      if (!blob) return;
      printPdfBlob(blob);
    } catch (err) {
      toastError(err, "Could not print badges");
    } finally {
      setPrinting(false);
    }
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
              <BadgePreview participant={previewParticipant} branding={branding} config={config} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Download</CardTitle>
              <CardDescription>Generate a print-ready PDF.</CardDescription>
            </CardHeader>
            <CardContent>
              <Text variant="muted">
                <span className="tabular-nums">{selectedRegistrations.length}</span> badge(s) across{" "}
                <span className="tabular-nums">{sheetCount}</span> {config.paperSize.toUpperCase()}{" "}
                sheet(s)
              </Text>
            </CardContent>
            <CardFooter>
              <Row gap={2} className="w-full">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={handlePrint}
                  disabled={printing || downloading || !canGenerate}
                >
                  {printing ? "Printing…" : "Print"}
                </Button>
                <Button
                  className="flex-1"
                  onClick={handleDownload}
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

import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { useSelector } from "@tanstack/react-form";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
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
import { PrintablesSkeleton } from "@/features/printables/printables-skeleton";
import { ParticipantPicker } from "@/features/printables/participant-picker";
import { PrintablesCustomizer } from "@/features/printables/printables-customizer";
import { generateBadgePdfBlob } from "@/features/printables/pdf/generate-pdf";
import { normalizeBadgeExportConfig } from "@/features/printables/export-config";
import { useRasterizedLogos } from "@/features/printables/use-rasterized-logos";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { LineSkeleton } from "@/components/line-skeleton";
import { Link } from "@tanstack/react-router";
import { PRINTABLE_KIND_LABELS } from "@/shared/printable-kinds";
import type { BadgeBranding, BadgeConfig } from "@/features/printables/printable-types";
import { DEFAULT_LINE_TEXT_COLOR } from "@/features/printables/badge-layout";
import { resolveParticipant, templateToConfig } from "@/features/printables/badge-template-config";
import { badgeConfigSchema, firstBadgeConfigError } from "@/shared/badge-config";
import { useAppForm } from "@/components/forms/form";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { toastError } from "@/lib/toast";
import type { EventDoc, OrgDoc } from "@/lib/convex-queries";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";

const BadgePreview = lazy(() =>
  import("@/features/printables/badge-preview").then((m) => ({
    default: m.BadgePreview,
  })),
);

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

export function PrintablePage({
  ids,
  templateId,
}: {
  ids: string | undefined;
  templateId: Id<"printableTemplates">;
}) {
  const { eventId, event } = useEvent();
  const { org } = useOrg();
  const { data: template } = useQuery(convexQuery(api.printables.getTemplate, { templateId }));

  const { data: registrations } = useQuery(
    convexQuery(api.registrations.listForEvent, { eventId }),
  );

  const { data: fields } = useQuery(
    convexQuery(api.participantFields.listForParticipantTable, { eventId }),
  );

  if (template === null) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>Printable not found</EmptyTitle>
          <EmptyDescription>
            It may have been deleted.{" "}
            <Link to="/dashboard/events/$event/printables" params={{ event: eventId }} search={{}}>
              Back to printables
            </Link>
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        {template ? (
          <>
            <Text variant="title">{template.name}</Text>
            <Text variant="muted">{PRINTABLE_KIND_LABELS[template.kind]}</Text>
          </>
        ) : (
          <>
            <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
            <LineSkeleton className="text-sm text-muted-foreground w-24" />
          </>
        )}
      </Stack>
      {event == null ||
      org == null ||
      template === undefined ||
      registrations === undefined ||
      fields === undefined ? (
        <PrintablesSkeleton />
      ) : (
        <PrintablesEditor
          event={event}
          org={org}
          template={template}
          registrations={registrations.rows}
          fields={fields}
          ids={ids}
        />
      )}
    </Stack>
  );
}

function PrintablesEditor({
  event,
  org,
  template,
  registrations,
  fields,
  ids,
}: {
  event: EventDoc;
  org: OrgDoc;
  template: NonNullable<Template>;
  registrations: Registration[];
  fields: ParticipantField[];
  ids: string | undefined;
}) {
  const saveTemplate = useMutation(api.printables.saveTemplate);
  const savedConfig = useMemo(() => templateToConfig(template), [template]);

  const form = useAppForm({
    defaultValues: savedConfig,
    validators: { onSubmit: badgeConfigSchema },
    onSubmit: async () => {
      try {
        if (await saveAndGetConfig()) toast.success("Printable saved");
      } catch (err) {
        toastError(err, "Could not save printable");
      }
    },
  });

  async function saveAndGetConfig(): Promise<boolean> {
    const value = form.state.values;
    badgeConfigSchema.parse(value);
    const saved = await saveTemplate({ templateId: template._id, ...value });

    if (!saved) return false;
    resetIfUnedited(form, value, templateToConfig(saved));

    return true;
  }

  useSyncedForm(form, template.updatedAt, template._id, () => savedConfig);

  const [selected, setSelected] = useState<Set<Id<"registrations">>>(() =>
    initialSelection(registrations, ids),
  );

  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);

  const rawSponsorLogoUrls = useMemo(
    () => template.sponsorLogos.map((logo) => logo.url) ?? [],
    [template],
  );

  const logos = useRasterizedLogos(org.logoUrl, rawSponsorLogoUrls);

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

  async function exportConfig(action: "download" | "print", draft: BadgeConfig) {
    if (selectedRegistrations.length === 0) return;
    const participants = selectedRegistrations.map((reg) => resolveParticipant(reg, fields));
    const config = normalizeBadgeExportConfig(draft);
    const setBusy = action === "download" ? setDownloading : setPrinting;
    setBusy(true);

    try {
      const blob = await generateBadgePdfBlob({
        participants,
        branding: { ...brandingFor(config), assetOrigin: window.location.origin },
        config,
      });

      if (action === "download") {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${slugifyFilename(event.name)}-${slugifyFilename(template.name)}.pdf`;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        printPdfBlob(blob);
      }
    } catch (err) {
      toastError(err, action === "download" ? "Could not generate the PDF" : "Could not print");
    } finally {
      setBusy(false);
    }
  }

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
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
      <Stack gap={6}>
        <ParticipantPicker
          registrations={registrations}
          selected={selected}
          onChange={setSelected}
        />

        <PrintablesCustomizer
          form={form}
          fields={fields}
          templateId={template._id}
          sponsorLogos={template.sponsorLogos}
          orgAccentColor={org.accentColor ?? DEFAULT_LINE_TEXT_COLOR}
          restoreValues={savedConfig}
        />
        <form.Subscribe selector={(state) => !state.isDefaultValue}>
          {(hasChanges) => <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />}
        </form.Subscribe>
      </Stack>

      <Stack gap={6} className="lg:sticky lg:top-6 self-start">
        <Card>
          <CardHeader>
            <CardTitle>Preview</CardTitle>
          </CardHeader>
          <CardContent>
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
  );
}

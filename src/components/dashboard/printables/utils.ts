import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { BadgeTemplateConfigKey } from "@/convex/lib/badge_template_fields";
import { formatAnswer, isReservedVariableKey } from "@/convex/lib/templateVariables";
import { DEFAULT_BADGE_CONFIG } from "@/components/dashboard/printables/types";
import type {
  BadgeConfig,
  BadgeHorizontalAlignment,
  BadgeLine,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

type Registration = FunctionReturnType<typeof api.registrations.listForEvent>["rows"][number];

type TemplateConfigSource = Pick<Doc<"printableTemplates">, BadgeTemplateConfigKey>;

function defaultLineAlignment(
  line: Pick<TemplateConfigSource["lines"][number], "id" | "horizontalAlignment">,
): BadgeHorizontalAlignment {
  return (
    line.horizontalAlignment ??
    DEFAULT_BADGE_CONFIG.lines.find((item) => item.id === line.id)?.horizontalAlignment ??
    "center"
  );
}

function lineToConfig(line: TemplateConfigSource["lines"][number]): BadgeLine {
  return { ...line, horizontalAlignment: defaultLineAlignment(line) };
}

function pickTemplateConfig(template: TemplateConfigSource): BadgeConfig {
  return {
    paperSize: template.paperSize,
    sheetOrientation: template.sheetOrientation,
    sheetMarginMm: template.sheetMarginMm,
    sheetBadgeGapXMm: template.sheetBadgeGapXMm,
    sheetBadgeGapYMm: template.sheetBadgeGapYMm,
    badge: template.badge,
    cutGuides: template.cutGuides,
    orgLogoHeightMm: template.orgLogoHeightMm,
    orgLogoAlignment: template.orgLogoAlignment ?? DEFAULT_BADGE_CONFIG.orgLogoAlignment,
    sponsorLogoHeightMm: template.sponsorLogoHeightMm,
    sponsorLogoAlignment:
      template.sponsorLogoAlignment ?? DEFAULT_BADGE_CONFIG.sponsorLogoAlignment,
    showLogo: template.showLogo,
    showSponsorLogos: template.showSponsorLogos,
    accentEnabled: template.accentEnabled,
    accentColorSource: template.accentColorSource,
    accentColorOverride: template.accentColorOverride,
    accentHeightMm: template.accentHeightMm,
    lineGapMm: template.lineGapMm,
    sponsorLogoGapMm: template.sponsorLogoGapMm,
    orgLogoTextGapMm: template.orgLogoTextGapMm,
    sponsorLogoTextGapMm: template.sponsorLogoTextGapMm,
    lines: template.lines.map(lineToConfig),
  };
}

export function templateToConfig(template: TemplateConfigSource): BadgeConfig {
  return pickTemplateConfig(template);
}

export function resolveParticipant(
  registration: Registration,
  fields: { _id: Id<"participantFields">; key: string }[],
): BadgeParticipant {
  const answersByKey = fields.reduce<Record<string, string>>((answers, field) => {
    const value = formatAnswer(registration.fieldValues[field._id]?.value ?? null);

    if (value && !isReservedVariableKey(field.key)) answers[field.key] = value;

    return answers;
  }, {});

  return {
    id: registration._id,
    name: registration.attendeeName,
    email: registration.attendeeEmail,
    answersByKey,
  };
}

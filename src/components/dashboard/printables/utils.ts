import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { DEFAULT_BADGE_CONFIG } from "@/components/dashboard/printables/types";
import type {
  BadgeConfig,
  BadgeHorizontalAlignment,
  BadgeLine,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";

type Registration = FunctionReturnType<typeof api.registrations.listForEvent>[number];

// Accept any source carrying the badge config fields — the enriched `getTemplate`
// query result and the raw doc returned by `saveTemplate` both qualify.
type TemplateConfigSource = Pick<
  Doc<"printableTemplates">,
  | "paperSize"
  | "sheetOrientation"
  | "sheetMarginMm"
  | "sheetBadgeGapXMm"
  | "sheetBadgeGapYMm"
  | "badgeWidthMm"
  | "badgeHeightMm"
  | "orgLogoHeightMm"
  | "orgLogoAlignment"
  | "sponsorLogoHeightMm"
  | "sponsorLogoAlignment"
  | "showSponsorLogos"
  | "cutGuides"
  | "cutGuideColor"
  | "cutGuideStrokeWidthMm"
  | "cutGuideRadiusMm"
  | "showLogo"
  | "accentEnabled"
  | "accentColorSource"
  | "accentColorOverride"
  | "contentPaddingMm"
  | "accentHeightMm"
  | "lineGapMm"
  | "sponsorLogoGapMm"
  | "orgLogoTextGapMm"
  | "sponsorLogoTextGapMm"
  | "lines"
>;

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

export function templateToConfig(template: TemplateConfigSource): BadgeConfig {
  return {
    paperSize: template.paperSize,
    sheetOrientation: template.sheetOrientation,
    sheetMarginMm: template.sheetMarginMm,
    sheetBadgeGapXMm: template.sheetBadgeGapXMm,
    sheetBadgeGapYMm: template.sheetBadgeGapYMm,
    badgeWidthMm: template.badgeWidthMm,
    badgeHeightMm: template.badgeHeightMm,
    orgLogoHeightMm: template.orgLogoHeightMm,
    orgLogoAlignment: template.orgLogoAlignment ?? DEFAULT_BADGE_CONFIG.orgLogoAlignment,
    sponsorLogoHeightMm: template.sponsorLogoHeightMm,
    sponsorLogoAlignment:
      template.sponsorLogoAlignment ?? DEFAULT_BADGE_CONFIG.sponsorLogoAlignment,
    showSponsorLogos: template.showSponsorLogos,
    cutGuides: template.cutGuides,
    cutGuideColor: template.cutGuideColor,
    cutGuideStrokeWidthMm: template.cutGuideStrokeWidthMm,
    cutGuideRadiusMm: template.cutGuideRadiusMm,
    showLogo: template.showLogo,
    accentEnabled: template.accentEnabled,
    accentColorSource: template.accentColorSource,
    accentColorOverride: template.accentColorOverride,
    contentPaddingMm: template.contentPaddingMm,
    accentHeightMm: template.accentHeightMm,
    lineGapMm: template.lineGapMm,
    sponsorLogoGapMm: template.sponsorLogoGapMm,
    orgLogoTextGapMm: template.orgLogoTextGapMm,
    sponsorLogoTextGapMm: template.sponsorLogoTextGapMm,
    lines: template.lines.map(lineToConfig),
  };
}

function formatAnswer(value: string | boolean | null): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value === null) return "";
  return value;
}

export function resolveParticipant(
  registration: Registration,
  fields: { _id: Id<"participantFields">; key: string }[],
): BadgeParticipant {
  const answersByKey = fields.reduce<Record<string, string>>((answers, field) => {
    const value = formatAnswer(registration.fieldValues[field._id]?.value ?? null);
    if (value) answers[field.key] = value;
    return answers;
  }, {});

  return {
    id: registration._id,
    name: registration.attendeeName,
    email: registration.attendeeEmail,
    answersByKey,
  };
}

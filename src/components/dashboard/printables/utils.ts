import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  DEFAULT_LINE_TEXT_COLOR,
  legacyLineSizeToMm,
} from "@/components/dashboard/printables/badge-layout";
import { DEFAULT_BADGE_CONFIG } from "@/components/dashboard/printables/types";
import type {
  BadgeConfig,
  BadgeLine,
  BadgeLineFontWeight,
  BadgeLinePosition,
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
  | "sponsorLogoHeightMm"
  | "showSponsorLogos"
  | "cutGuides"
  | "showLogo"
  | "accentEnabled"
  | "accentColorSource"
  | "accentColorOverride"
  | "fontFamily"
  | "contentPaddingMm"
  | "accentHeightMm"
  | "lineGapMm"
  | "sponsorLogoGapMm"
  | "orgLogoTextGapMm"
  | "sponsorLogoTextGapMm"
> & {
  cutGuideColor?: string;
  cutGuideStrokeWidthMm?: number;
  cutGuideRadiusMm?: number;
  lines: Array<
    {
      id: string;
      template: string;
      position: BadgeLinePosition;
      order: number;
    } & (
      | {
          fontSizeMm: number;
          fontWeight: BadgeLineFontWeight;
          textColor: string;
        }
      | {
          size: string;
        }
    )
  >;
};

function lineToConfig(line: TemplateConfigSource["lines"][number]): BadgeLine {
  if ("fontSizeMm" in line) return line;
  return {
    id: line.id,
    template: line.template,
    position: line.position,
    fontSizeMm: legacyLineSizeToMm(line.size),
    fontWeight: line.size === "lg" || line.size === "xl" ? 600 : 400,
    textColor: DEFAULT_LINE_TEXT_COLOR,
    order: line.order,
  };
}

export function templateToConfig(template: TemplateConfigSource): BadgeConfig {
  return {
    paperSize: template.paperSize,
    sheetOrientation: template.sheetOrientation ?? DEFAULT_BADGE_CONFIG.sheetOrientation,
    sheetMarginMm: template.sheetMarginMm ?? DEFAULT_BADGE_CONFIG.sheetMarginMm,
    sheetBadgeGapXMm: template.sheetBadgeGapXMm ?? DEFAULT_BADGE_CONFIG.sheetBadgeGapXMm,
    sheetBadgeGapYMm: template.sheetBadgeGapYMm ?? DEFAULT_BADGE_CONFIG.sheetBadgeGapYMm,
    badgeWidthMm: template.badgeWidthMm,
    badgeHeightMm: template.badgeHeightMm,
    orgLogoHeightMm: template.orgLogoHeightMm,
    sponsorLogoHeightMm: template.sponsorLogoHeightMm,
    showSponsorLogos: template.showSponsorLogos,
    cutGuides: template.cutGuides,
    cutGuideColor: template.cutGuideColor ?? DEFAULT_BADGE_CONFIG.cutGuideColor,
    cutGuideStrokeWidthMm:
      template.cutGuideStrokeWidthMm ?? DEFAULT_BADGE_CONFIG.cutGuideStrokeWidthMm,
    cutGuideRadiusMm: template.cutGuideRadiusMm ?? DEFAULT_BADGE_CONFIG.cutGuideRadiusMm,
    showLogo: template.showLogo,
    accentEnabled: template.accentEnabled,
    accentColorSource: template.accentColorSource,
    accentColorOverride: template.accentColorOverride,
    fontFamily: template.fontFamily,
    contentPaddingMm: template.contentPaddingMm ?? DEFAULT_BADGE_CONFIG.contentPaddingMm,
    accentHeightMm: template.accentHeightMm ?? DEFAULT_BADGE_CONFIG.accentHeightMm,
    lineGapMm: template.lineGapMm ?? DEFAULT_BADGE_CONFIG.lineGapMm,
    sponsorLogoGapMm: template.sponsorLogoGapMm ?? DEFAULT_BADGE_CONFIG.sponsorLogoGapMm,
    orgLogoTextGapMm: template.orgLogoTextGapMm ?? DEFAULT_BADGE_CONFIG.orgLogoTextGapMm,
    sponsorLogoTextGapMm:
      template.sponsorLogoTextGapMm ?? DEFAULT_BADGE_CONFIG.sponsorLogoTextGapMm,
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

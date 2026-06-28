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
  | "badgeWidthMm"
  | "badgeHeightMm"
  | "orgLogoHeightMm"
  | "sponsorLogoHeightMm"
  | "cutGuides"
  | "showLogo"
  | "accentMode"
  | "accentColorOverride"
  | "fontFamily"
  | "contentPaddingMm"
  | "accentHeightMm"
  | "lineGapMm"
  | "sponsorLogoGapMm"
  | "obstacleGapMm"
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
    badgeWidthMm: template.badgeWidthMm,
    badgeHeightMm: template.badgeHeightMm,
    orgLogoHeightMm: template.orgLogoHeightMm,
    sponsorLogoHeightMm: template.sponsorLogoHeightMm,
    cutGuides: template.cutGuides,
    cutGuideColor: template.cutGuideColor ?? DEFAULT_BADGE_CONFIG.cutGuideColor,
    cutGuideStrokeWidthMm:
      template.cutGuideStrokeWidthMm ?? DEFAULT_BADGE_CONFIG.cutGuideStrokeWidthMm,
    cutGuideRadiusMm: template.cutGuideRadiusMm ?? DEFAULT_BADGE_CONFIG.cutGuideRadiusMm,
    showLogo: template.showLogo,
    accentMode: template.accentMode,
    accentColorOverride: template.accentColorOverride,
    fontFamily: template.fontFamily,
    contentPaddingMm: template.contentPaddingMm ?? DEFAULT_BADGE_CONFIG.contentPaddingMm,
    accentHeightMm: template.accentHeightMm ?? DEFAULT_BADGE_CONFIG.accentHeightMm,
    lineGapMm: template.lineGapMm ?? DEFAULT_BADGE_CONFIG.lineGapMm,
    sponsorLogoGapMm: template.sponsorLogoGapMm ?? DEFAULT_BADGE_CONFIG.sponsorLogoGapMm,
    obstacleGapMm: template.obstacleGapMm ?? DEFAULT_BADGE_CONFIG.obstacleGapMm,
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

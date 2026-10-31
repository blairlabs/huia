import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { BadgeTemplateConfigKey } from "@/shared/badge-template-fields";
import { formatAnswer, isReservedVariableKey } from "@/shared/template-variables";
import { isTextAnswer, type ParticipantFieldType } from "@/shared/participant-answers";
import { isCountryCode } from "@/shared/country";
import { DEFAULT_BADGE_CONFIG } from "@/features/printables/printable-types";
import type {
  BadgeConfig,
  BadgeHorizontalAlignment,
  BadgeLine,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type BadgeRegistration = Pick<
  FunctionReturnType<typeof api.registrations.listForEvent>["rows"][number],
  "_id" | "attendeeName" | "attendeeEmail" | "fieldValues"
>;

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
    kind: template.kind,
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
    flagFieldKey: template.flagFieldKey,
    flagHeightMm: template.flagHeightMm,
    lines: template.lines.map(lineToConfig),
  };
}

export function templateToConfig(template: TemplateConfigSource): BadgeConfig {
  return pickTemplateConfig(template);
}

export function resolveParticipant(
  registration: BadgeRegistration,
  fields: { _id: Id<"participantFields">; key: string; type: ParticipantFieldType }[],
): BadgeParticipant {
  const answersByKey: Record<string, string> = {};
  const flagCodesByKey: Record<string, string> = {};

  for (const field of fields) {
    if (isReservedVariableKey(field.key)) continue;
    const entry = registration.fieldValues[field._id];
    const value = formatAnswer(entry);

    if (value) answersByKey[field.key] = value;

    if (field.type === "country" && isTextAnswer(entry?.value) && isCountryCode(entry.value)) {
      flagCodesByKey[field.key] = entry.value;
    }
  }

  return {
    id: registration._id,
    name: registration.attendeeName,
    email: registration.attendeeEmail,
    answersByKey,
    flagCodesByKey,
  };
}

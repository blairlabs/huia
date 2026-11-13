import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { BadgeTemplateConfigKey } from "@/shared/badge-template-fields";
import { formatAnswer, isReservedVariableKey } from "@/shared/template-variables";
import type { BadgeConfig, BadgeParticipant } from "@/features/printables/printable-types";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type BadgeRegistration = Pick<
  FunctionReturnType<typeof api.registrations.listForEvent>["rows"][number],
  "_id" | "attendeeName" | "attendeeEmail" | "fieldValues"
>;

type TemplateConfigSource = Pick<Doc<"printableTemplates">, BadgeTemplateConfigKey>;

function pickTemplateConfig(template: TemplateConfigSource): BadgeConfig {
  return {
    paperSize: template.paperSize,
    sheetOrientation: template.sheetOrientation,
    badge: template.badge,
    orgLogoHeightMm: template.orgLogoHeightMm,
    sponsorLogoHeightMm: template.sponsorLogoHeightMm,
    showLogo: template.showLogo,
    showSponsorLogos: template.showSponsorLogos,
    accentEnabled: template.accentEnabled,
    accentColorSource: template.accentColorSource,
    accentColorOverride: template.accentColorOverride,
    lineGapMm: template.lineGapMm,
    lines: template.lines,
  };
}

export function templateToConfig(template: TemplateConfigSource): BadgeConfig {
  return pickTemplateConfig(template);
}

export function resolveParticipant(
  registration: BadgeRegistration,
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

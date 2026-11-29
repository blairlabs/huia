import type { Doc } from "@/convex/_generated/dataModel";
import { formatAnswer, isReservedVariableKey } from "@/shared/template-variables";
import type { BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";
import type { Registration } from "@/features/participants/participant-types";

export type BadgeRegistration = Pick<
  Registration,
  "_id" | "attendeeName" | "attendeeEmail" | "fieldValues"
>;

type TemplateConfigSource = Pick<Doc<"badgeTemplates">, keyof BadgeConfig>;

function pickTemplateConfig(template: TemplateConfigSource): BadgeConfig {
  return {
    paperSize: template.paperSize,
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
  fields: Pick<Doc<"participantFields">, "_id" | "key" | "options">[],
): BadgeParticipant {
  const answersByKey = fields.reduce<Record<string, string>>((answers, field) => {
    const value = formatAnswer(registration.fieldValues[field._id]?.value ?? null, field.options);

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

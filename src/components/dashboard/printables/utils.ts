import type { Doc } from "@/convex/_generated/dataModel";
import {
  BADGE_TEMPLATE_CONFIG_KEYS,
  type BadgeTemplateConfigKey,
} from "@/convex/lib/badge_template_fields";
import { DEFAULT_BADGE_CONFIG } from "@/components/dashboard/printables/types";
import type {
  BadgeConfig,
  BadgeHorizontalAlignment,
  BadgeLine,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type Registration = FunctionReturnType<typeof api.registrations.listForEvent>[number];

type TemplateConfigSource = Pick<
  Doc<"printableTemplates">,
  (typeof BADGE_TEMPLATE_CONFIG_KEYS)[number] | "lines"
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

function pickTemplateConfig(template: TemplateConfigSource): Omit<BadgeConfig, "lines"> {
  const result = {} as Omit<BadgeConfig, "lines">;
  for (const key of BADGE_TEMPLATE_CONFIG_KEYS) {
    (result as Record<BadgeTemplateConfigKey, Omit<BadgeConfig, "lines">[BadgeTemplateConfigKey]>)[
      key
    ] = template[key];
  }
  return result;
}

export function templateToConfig(template: TemplateConfigSource): BadgeConfig {
  return {
    ...pickTemplateConfig(template),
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

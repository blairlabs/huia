import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type {
  BadgeConfig,
  BadgeLine,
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
  | "cutGuides"
  | "showLogo"
  | "accentMode"
  | "accentColorOverride"
  | "fontFamily"
  | "lines"
>;

// Structural identity of the badge lines, used to remount the PDF preview only
// when lines are added, removed, reordered, or moved between positions. Excludes
// the template *text* so typing into a line flows through the debounced update
// path instead of remounting (and synchronously re-rendering) on every keystroke.
export function badgeLinesStructureKey(lines: BadgeLine[]): string {
  return lines.map((line) => `${line.id}:${line.order}:${line.position}:${line.size}`).join("|");
}

export function templateToConfig(template: TemplateConfigSource): BadgeConfig {
  return {
    paperSize: template.paperSize,
    badgeWidthMm: template.badgeWidthMm,
    badgeHeightMm: template.badgeHeightMm,
    cutGuides: template.cutGuides,
    showLogo: template.showLogo,
    accentMode: template.accentMode,
    accentColorOverride: template.accentColorOverride,
    fontFamily: template.fontFamily,
    lines: template.lines,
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

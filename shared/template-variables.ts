import type { Doc } from "@/convex/_generated/dataModel";
import { isSelectAnswer, selectAnswerLabel } from "@/shared/participant-answers";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import type { ParticipantFieldOption } from "@/shared/participant-fields";
import { isPhoneAnswer, phoneAnswerDisplay } from "@/shared/phone";

type TemplateRegistration = Pick<Doc<"registrations">, "attendeeName" | "attendeeEmail"> & {
  fieldValues: Record<string, Pick<Doc<"registrations">["fieldValues"][string], "value">>;
};

type TemplateField = Pick<Doc<"participantFields">, "_id" | "key" | "label" | "options">;

/** A variable offered in template editors, with an insertion key and a human-readable label. */
export type TemplateVariable = { key: string; label: string };

const VARIABLE_PATTERN = /\{\{\s*([\w-]+)\s*\}\}/g;
const RESERVED_VARIABLE_KEYS = new Set(["name", "email"]);

/** Identifies the exact keys reserved for built-in Participant details rather than Participant Fields. */
export function isReservedVariableKey(key: string): boolean {
  return RESERVED_VARIABLE_KEYS.has(key);
}

/** Formats absent answers as empty text and prefers current select option labels over stored labels. */
export function formatAnswer(
  value: ParticipantAnswerValue,
  options?: ParticipantFieldOption[],
): string {
  if (value === true) return "Yes";

  if (value === false) return "No";

  if (value === null) return "";

  if (isPhoneAnswer(value)) return phoneAnswerDisplay(value);

  if (isSelectAnswer(value)) return selectAnswerLabel(options, value);

  return value;
}

/** Builds replacements for one Registration, with built-ins winning key collisions and unanswered fields left blank. */
export function buildVariableMap(
  registration: TemplateRegistration,
  fields: Pick<TemplateField, "_id" | "key" | "options">[],
) {
  const vars: Record<string, string> = {};

  vars.name = registration.attendeeName;
  vars.email = registration.attendeeEmail;

  for (const field of fields) {
    if (isReservedVariableKey(field.key)) continue;
    vars[field.key] = formatAnswer(
      registration.fieldValues[field._id]?.value ?? null,
      field.options,
    );
  }

  return vars;
}

/** Uses Admin details and bracketed field labels for test sends, falling back to email for a blank name. */
export function buildTestVariableMap(
  admin: { name?: string; email: string },
  fields: Pick<TemplateField, "key" | "label">[],
) {
  const vars: Record<string, string> = {};

  vars.name = admin.name?.trim() || admin.email;
  vars.email = admin.email;

  for (const field of fields) {
    if (isReservedVariableKey(field.key)) continue;
    vars[field.key] = `[${field.label}]`;
  }

  return vars;
}

/** Replaces `{{key}}` placeholders with lookup values or empty text; keys allow ASCII letters, digits, underscores and hyphens. */
export function interpolate(template: string, vars: Record<string, string>): string {
  return template.replaceAll(VARIABLE_PATTERN, (_, key: string) => vars[key] ?? "");
}

/** Collects distinct keys recognised by `interpolate`, in first-seen order. */
export function extractTemplateVariableKeys(templates: readonly string[]): Set<string> {
  const keys = new Set<string>();

  for (const template of templates) {
    for (const match of template.matchAll(VARIABLE_PATTERN)) {
      const key = match[1];

      if (key) keys.add(key);
    }
  }

  return keys;
}

/** Lists built-in Participant variables first, then non-reserved fields in the supplied order. */
export function availableVariables(
  fields: Pick<TemplateField, "key" | "label">[],
): TemplateVariable[] {
  return [
    { key: "name", label: "Name" },
    { key: "email", label: "Email" },
    ...fields.flatMap((field) =>
      isReservedVariableKey(field.key) ? [] : [{ key: field.key, label: field.label }],
    ),
  ];
}

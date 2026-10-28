// Shared `{{ variable }}` templating used by both printable badges and
// broadcast emails, so there is a single source of truth for how participant data
// is turned into merge variables and substituted into a template string.

type AnswerValue = string | boolean | null;

type FieldValueEntry = { value: AnswerValue };

type TemplateRegistration = {
  attendeeName: string;
  attendeeEmail: string;
  fieldValues: Record<string, FieldValueEntry>;
};

type TemplateField = { _id: string; key: string; label: string };

// Matches `{{ key }}` with optional surrounding whitespace; keys are the
// slugified variable names stored on participant fields (see participantFields).
const VARIABLE_PATTERN = /\{\{\s*([\w-]+)\s*\}\}/g;
const RESERVED_VARIABLE_KEYS = new Set(["name", "email"]);

export function isReservedVariableKey(key: string): boolean {
  return RESERVED_VARIABLE_KEYS.has(key);
}

export function formatAnswer(value: AnswerValue): string {
  if (value === true) return "Yes";

  if (value === false) return "No";

  if (value === null) return "";

  return value;
}

// Build the `key -> formatted value` map for a registration: the built-in
// `name`/`email` plus each participant field keyed by its variable `key`.
export function buildVariableMap(
  registration: TemplateRegistration,
  fields: Pick<TemplateField, "_id" | "key">[],
) {
  const vars: Record<string, string> = {};

  vars.name = registration.attendeeName;
  vars.email = registration.attendeeEmail;

  for (const field of fields) {
    if (isReservedVariableKey(field.key)) continue;
    vars[field.key] = formatAnswer(registration.fieldValues[field._id]?.value ?? null);
  }

  return vars;
}

// Substitute `{{ key }}` placeholders. Unknown keys resolve to an empty string
// so a stray or removed variable never leaks braces into the output.
export function interpolate(template: string, vars: Record<string, string>): string {
  return template.replaceAll(VARIABLE_PATTERN, (_, key: string) => vars[key] ?? "");
}

// The variables an organiser can insert, for the compose UI's variable picker.
export function availableVariables(
  fields: Pick<TemplateField, "key" | "label">[],
): { key: string; label: string }[] {
  return [
    { key: "name", label: "Name" },
    { key: "email", label: "Email" },
    ...fields.flatMap((field) =>
      isReservedVariableKey(field.key) ? [] : [{ key: field.key, label: field.label }],
    ),
  ];
}

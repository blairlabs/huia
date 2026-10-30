import { countryName } from "./country";

type AnswerValue = string | boolean | null;

type FieldValueEntry = { value: AnswerValue; typeSnapshot?: string };

type TemplateRegistration = {
  attendeeName: string;
  attendeeEmail: string;
  fieldValues: Record<string, FieldValueEntry>;
};

type TemplateField = { _id: string; key: string; label: string };

const VARIABLE_PATTERN = /\{\{\s*([\w-]+)\s*\}\}/g;
const RESERVED_VARIABLE_KEYS = new Set(["name", "email"]);

export function isReservedVariableKey(key: string): boolean {
  return RESERVED_VARIABLE_KEYS.has(key);
}

export function formatAnswer(entry: FieldValueEntry | undefined): string {
  const value = entry?.value ?? null;

  if (value === true) return "Yes";

  if (value === false) return "No";

  if (value === null) return "";

  return entry?.typeSnapshot === "country" && value ? countryName(value) : value;
}

export function buildVariableMap(
  registration: TemplateRegistration,
  fields: Pick<TemplateField, "_id" | "key">[],
) {
  const vars: Record<string, string> = {};

  vars.name = registration.attendeeName;
  vars.email = registration.attendeeEmail;

  for (const field of fields) {
    if (isReservedVariableKey(field.key)) continue;
    vars[field.key] = formatAnswer(registration.fieldValues[field._id]);
  }

  return vars;
}

export function interpolate(template: string, vars: Record<string, string>): string {
  return template.replaceAll(VARIABLE_PATTERN, (_, key: string) => vars[key] ?? "");
}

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

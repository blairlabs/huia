export type ParticipantAnswerValue = string | boolean | null;
export type ParticipantFieldType = "text" | "textarea" | "select" | "checkbox";

export function answerHasValue(value: ParticipantAnswerValue | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return value === true;
}

export function isAnswerEmpty(
  raw: ParticipantAnswerValue | undefined,
  fieldType: ParticipantFieldType,
): boolean {
  return (
    raw === undefined ||
    raw === null ||
    (typeof raw === "string" && raw.trim() === "") ||
    (fieldType === "checkbox" && raw === false)
  );
}

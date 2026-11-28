import { CheckIcon } from "lucide-react";
import { Text } from "@/components/text";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import { isPhoneAnswer, phoneAnswerDisplay } from "@/shared/phone";

// fallow-ignore-next-line complexity -- each branch renders one Participant answer shape.
export function FieldValueCell({ value }: { value: ParticipantAnswerValue | undefined }) {
  if (value === null || value === undefined) return <Text variant="muted">—</Text>;

  if (value === true) return <CheckIcon className="size-4 text-foreground" />;

  if (value === false) return <Text variant="muted">—</Text>;

  if (isPhoneAnswer(value)) {
    return <span className="tabular-nums">{phoneAnswerDisplay(value)}</span>;
  }

  return <span>{value}</span>;
}

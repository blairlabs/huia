import { CheckIcon } from "lucide-react";
import { Text } from "@/components/text";
import {
  isSelectAnswer,
  selectAnswerLabel,
  type ParticipantAnswerValue,
} from "@/shared/participant-answers";
import type { ParticipantFieldOption } from "@/shared/participant-fields";
import { isPhoneAnswer, phoneAnswerDisplay } from "@/shared/phone";

export function FieldValueCell({
  value,
  options,
}: {
  value: ParticipantAnswerValue | undefined;
  options?: ParticipantFieldOption[];
}) {
  if (value === null || value === undefined) return <Text variant="muted">—</Text>;

  if (value === true) return <CheckIcon className="size-4 text-foreground" />;

  if (value === false) return <Text variant="muted">—</Text>;

  if (isPhoneAnswer(value)) {
    return <span className="tabular-nums">{phoneAnswerDisplay(value)}</span>;
  }

  if (isSelectAnswer(value)) return <span>{selectAnswerLabel(options, value)}</span>;

  return <span>{value}</span>;
}

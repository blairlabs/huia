import { CheckIcon } from "lucide-react";
import { CopyTextButton } from "@/components/copy-text-button";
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
    return (
      <CopyTextButton
        masked
        subject="phone number"
        value={phoneAnswerDisplay(value)}
        className="tabular-nums"
      />
    );
  }

  if (isSelectAnswer(value)) return <span>{selectAnswerLabel(options, value)}</span>;

  return <span>{value}</span>;
}

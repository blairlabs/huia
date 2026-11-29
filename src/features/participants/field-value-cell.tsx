import { CheckIcon } from "lucide-react";
import { CopyTextButton } from "@/components/copy-text-button";
import { Text } from "@/components/text";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import { isPhoneAnswer, phoneAnswerDisplay } from "@/shared/phone";

// fallow-ignore-next-line complexity -- each branch renders one Participant answer shape.
export function FieldValueCell({ value }: { value: ParticipantAnswerValue | undefined }) {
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

  return <span>{value}</span>;
}

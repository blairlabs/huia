import { CheckIcon } from "lucide-react";
import { Text } from "@/components/text";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";

// fallow-ignore-next-line complexity -- each branch renders one Participant answer shape.
export function FieldValueCell({ value }: { value: ParticipantAnswerValue | undefined }) {
  if (value === null || value === undefined) return <Text variant="muted">—</Text>;

  if (value === true) return <CheckIcon size={16} className="text-foreground" />;

  if (value === false) return <Text variant="muted">—</Text>;

  return <span>{value}</span>;
}

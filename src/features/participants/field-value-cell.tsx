import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { Text } from "@/components/text";
import type { AnswerValue } from "@/features/participants/participant-types";

// fallow-ignore-next-line complexity -- each branch renders one Participant answer shape.
export function FieldValueCell({ value }: { value: AnswerValue | undefined }) {
  if (value === null || value === undefined) return <Text variant="muted">—</Text>;

  if (value === true)
    return <HugeiconsIcon icon={Tick02Icon} size={16} className="text-foreground" />;

  if (value === false) return <Text variant="muted">—</Text>;

  return <span>{value}</span>;
}

import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon } from "@hugeicons/core-free-icons";
import { Text } from "@/components/text";
import { CountryFlag } from "@/components/country-select";
import type { AnswerValue } from "@/features/participants/participant-types";
import type { ParticipantFieldType } from "@/shared/participant-answers";
import { countryName, isCountryCode } from "@/shared/country";

// fallow-ignore-next-line complexity -- each branch renders one Participant answer shape.
export function FieldValueCell({
  value,
  type,
}: {
  value: AnswerValue | undefined;
  type: ParticipantFieldType;
}) {
  if (value === null || value === undefined) return <Text variant="muted">—</Text>;

  if (value === true)
    return <HugeiconsIcon icon={Tick02Icon} size={16} className="text-foreground" />;

  if (value === false) return <Text variant="muted">—</Text>;

  if (type === "country" && isCountryCode(value)) {
    return (
      <span className="inline-flex items-center gap-2">
        <CountryFlag code={value} />
        {countryName(value)}
      </span>
    );
  }

  return <span>{value}</span>;
}

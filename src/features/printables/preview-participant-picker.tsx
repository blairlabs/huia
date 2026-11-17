import { useId } from "react";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Label } from "@/components/ui/label";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
} from "@/components/ui/combobox";
import type { BadgeParticipant } from "@/features/printables/printable-types";

function participantLabel(participant: BadgeParticipant): string {
  return participant.email ? `${participant.name} (${participant.email})` : participant.name;
}

export function PreviewParticipantPicker({
  participants,
  value,
  onChange,
}: {
  participants: BadgeParticipant[];
  value: BadgeParticipant | undefined;
  onChange: (participant: BadgeParticipant) => void;
}) {
  const inputId = useId();

  if (participants.length === 0) {
    return (
      <Text variant="muted">
        No Participants yet, so the preview shows each line&apos;s placeholders.
      </Text>
    );
  }

  return (
    <Stack gap={2}>
      <Label htmlFor={inputId}>Preview as</Label>
      <Combobox
        items={participants}
        value={value ?? null}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
        itemToStringLabel={(participant) => participant.name}
        isItemEqualToValue={(item, selected) => item.id === selected.id}
      >
        <ComboboxInput id={inputId} placeholder="Search Participants…" />
        <ComboboxPopup>
          <ComboboxEmpty>No Participants match.</ComboboxEmpty>
          <ComboboxList>
            {(participant: BadgeParticipant) => (
              <ComboboxItem key={participant.id} value={participant}>
                {participantLabel(participant)}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxPopup>
      </Combobox>
    </Stack>
  );
}

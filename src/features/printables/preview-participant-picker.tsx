import { useId, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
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
import { useDebouncedValue } from "@/features/check-in/use-debounced-value";
import { resolveParticipant } from "@/features/printables/badge-template-config";
import type { BadgeParticipant } from "@/features/printables/printable-types";

const SEARCH_DEBOUNCE_MS = 250;

function participantLabel(participant: BadgeParticipant): string {
  return participant.email ? `${participant.name} (${participant.email})` : participant.name;
}

export function PreviewParticipantPicker({
  eventId,
  fields,
  participants,
  value,
  onChange,
}: {
  eventId: Id<"events">;
  fields: Pick<Doc<"participantFields">, "_id" | "key">[];
  participants: BadgeParticipant[];
  value: BadgeParticipant | undefined;
  onChange: (participant: BadgeParticipant) => void;
}) {
  const inputId = useId();
  const [term, setTerm] = useState("");
  const typedTerm = term.trim();
  const searchTerm = useDebouncedValue(typedTerm, SEARCH_DEBOUNCE_MS);

  const { data: matches, isFetching } = useQuery({
    ...convexQuery(
      api.registrations.searchForEvent,
      searchTerm ? { eventId, term: searchTerm } : "skip",
    ),
    placeholderData: keepPreviousData,
  });

  const searched = useMemo(
    () => matches?.map((registration) => resolveParticipant(registration, fields)),
    [matches, fields],
  );

  if (participants.length === 0) {
    return (
      <Text variant="muted">
        No Participants yet, so the preview shows each line&apos;s placeholders.
      </Text>
    );
  }

  const items = typedTerm ? (searched ?? []) : participants;
  const searching = typedTerm !== "" && (typedTerm !== searchTerm || isFetching);

  return (
    <Stack gap={2}>
      <Label htmlFor={inputId}>Preview as</Label>
      <Combobox
        items={items}
        filter={null}
        value={value ?? null}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
        onInputValueChange={(next, details) => {
          setTerm(details.reason === "input-change" ? next : "");
        }}
        itemToStringLabel={(participant) => participant.name}
        isItemEqualToValue={(item, selected) => item.id === selected.id}
      >
        <ComboboxInput id={inputId} placeholder="Search Participants…" />
        <ComboboxPopup>
          <ComboboxEmpty>{searching ? "Searching…" : "No Participants match."}</ComboboxEmpty>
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

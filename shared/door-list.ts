import { APP_LOCALE } from "@/shared/locale";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import { eventPdfFilename } from "@/shared/pdf-filename";

export type DoorListSortableParticipant = {
  _id: string;
  attendeeName: string;
  attendeeEmail: string;
};

export type DoorListOrientationInput = {
  sessionCount: number;
  includeEmail: boolean;
  fieldCount: number;
};

const doorListCollator = new Intl.Collator(APP_LOCALE, {
  sensitivity: "base",
  numeric: true,
});

function doorListSurnameKey(name: string): string {
  return name.trim().split(/\s+/).at(-1) ?? "";
}

export function compareDoorListParticipants(
  left: DoorListSortableParticipant,
  right: DoorListSortableParticipant,
): number {
  return (
    doorListCollator.compare(
      doorListSurnameKey(left.attendeeName),
      doorListSurnameKey(right.attendeeName),
    ) ||
    doorListCollator.compare(left.attendeeName, right.attendeeName) ||
    doorListCollator.compare(left.attendeeEmail, right.attendeeEmail) ||
    left._id.localeCompare(right._id)
  );
}

export function sortDoorListParticipants<TParticipant extends DoorListSortableParticipant>(
  participants: TParticipant[],
): TParticipant[] {
  return participants.toSorted(compareDoorListParticipants);
}

export function doorListOrientation({
  sessionCount,
  includeEmail,
  fieldCount,
}: DoorListOrientationInput): "portrait" | "landscape" {
  const idealWidthMm = 55 + sessionCount * 8 + (includeEmail ? 55 : 0) + fieldCount * 38;

  return idealWidthMm <= 190 ? "portrait" : "landscape";
}

export function formatDoorListAnswer(value: ParticipantAnswerValue | undefined): string {
  if (value === true) return "Yes";

  if (value === false || value === null || value === undefined) return "";

  return value;
}

export function doorListPdfFilename(eventName: string): string {
  return eventPdfFilename(eventName, "door-list");
}

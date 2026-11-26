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

const doorListGraphemeSegmenter = new Intl.Segmenter(APP_LOCALE, {
  granularity: "grapheme",
});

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

function doorListCellMaxChars(widthMm: number): number {
  return Math.max(8, Math.floor((widthMm - 3) * 0.55));
}

export function doorListCellLineCount(text: string, widthMm: number): number {
  const maxChars = doorListCellMaxChars(widthMm);

  return text.split("\n").reduce((lineCount, line) => {
    const chars = Array.from(doorListGraphemeSegmenter.segment(line)).length;

    return lineCount + Math.max(1, Math.ceil(chars / maxChars));
  }, 0);
}

export function doorListAnswerNeedsAppendix(answer: string, widthMm: number): boolean {
  return answer.length > 500 || doorListCellLineCount(answer, widthMm) > 30;
}

export function wrapDoorListCellText(text: string, widthMm: number): string {
  const maxChars = doorListCellMaxChars(widthMm);

  return text
    .split(/(\s+)/)
    .map((part) => {
      const chars = Array.from(
        doorListGraphemeSegmenter.segment(part),
        (segment) => segment.segment,
      );

      if (part.trim() === "" || chars.length <= maxChars) return part;
      const lines: string[] = [];

      for (let index = 0; index < chars.length; index += maxChars) {
        lines.push(chars.slice(index, index + maxChars).join(""));
      }

      return lines.join("\n");
    })
    .join("");
}

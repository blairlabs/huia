import { APP_LOCALE } from "@/shared/locale";
import { isSelectAnswer, selectAnswerLabel } from "@/shared/participant-answers";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import type { ParticipantFieldOption } from "@/shared/participant-fields";
import { isPhoneAnswer, phoneAnswerDisplay } from "@/shared/phone";
import { eventPdfFilename } from "@/shared/pdf-filename";

/** Sort keys for a Participant row, including email even when it is not printed. */
export type DoorListSortableParticipant = {
  _id: string;
  attendeeName: string;
  attendeeEmail: string;
};

/** A4 PDF orientation, which determines the available table width. */
export type DoorListOrientation = "portrait" | "landscape";

/** Pass only the sessions and optional columns being printed; the name column is implicit. */
export type DoorListLayoutInput = {
  sessionNames: string[];
  includeEmail: boolean;
  fieldCount: number;
};

/** Page orientation, width in millimetres per session column, and how to label those columns. */
export type DoorListLayout = {
  orientation: DoorListOrientation;
  sessionMm: number;
  sessionHeaders: "names" | "numbers";
};

/** Usable A4 width in millimetres after subtracting both 10 mm side margins. */
export const DOOR_LIST_PAGE_WIDTH_MM = { portrait: 190, landscape: 277 } as const;

const IDEAL_COLUMN_MM = { name: 55, email: 55, field: 38 } as const;
const MINIMUM_COLUMN_MM = { name: 45, email: 45, field: 30 } as const;
const COLUMN_WEIGHT = { name: 1.2, email: 1.4, field: 1.5 } as const;
const NUMBERED_SESSION_MM = 8;
const NAMED_SESSION_MIN_MM = 12;
const NAMED_SESSION_MAX_MM = 26;
const SESSION_LABEL_MM_PER_CHAR = 1.4;
const SESSION_LABEL_SINGLE_LINE_CHARS = 12;
const SESSION_LABEL_MAX_LINES = 3;
const SESSION_CELL_PADDING_MM = 3;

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

/**
 * Compares the last whitespace-delimited name part, then full name and email, using
 * case- and accent-insensitive numeric collation in the app locale. Breaks ties by row ID using default `localeCompare`.
 */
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

/** Applies the Door list comparator to a new array without reordering the input. */
export function sortDoorListParticipants<TParticipant extends DoorListSortableParticipant>(
  participants: TParticipant[],
): TParticipant[] {
  return participants.toSorted(compareDoorListParticipants);
}

function columnsMm(
  widths: { name: number; email: number; field: number },
  includeEmail: boolean,
  fieldCount: number,
): number {
  return widths.name + (includeEmail ? widths.email : 0) + fieldCount * widths.field;
}

const WIDE_GRAPHEME =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF00-\uFFEF]/u;

function graphemes(text: string): string[] {
  return Array.from(doorListGraphemeSegmenter.segment(text), (segment) => segment.segment);
}

function graphemeWidthUnits(grapheme: string): number {
  return WIDE_GRAPHEME.test(grapheme) ? 2 : 1;
}

function textWidthUnits(text: string): number {
  return graphemes(text).reduce((units, grapheme) => units + graphemeWidthUnits(grapheme), 0);
}

function namedSessionMm(sessionNames: string[]): number | null {
  const labelMm = Math.max(
    0,
    ...sessionNames.map((name) => {
      const longestWord = Math.max(...name.trim().split(/\s+/).map(textWidthUnits));

      const nameChars = textWidthUnits(name);

      return Math.max(
        longestWord,
        Math.min(
          nameChars,
          Math.max(SESSION_LABEL_SINGLE_LINE_CHARS, nameChars / SESSION_LABEL_MAX_LINES),
        ),
      );
    }),
  );

  const widthMm = Math.max(
    NAMED_SESSION_MIN_MM,
    labelMm * SESSION_LABEL_MM_PER_CHAR + SESSION_CELL_PADDING_MM,
  );

  return widthMm <= NAMED_SESSION_MAX_MM ? widthMm : null;
}

/**
 * Prefers named session headers in portrait at ideal widths, then in landscape at minimum widths.
 * A single oversized name gets the maximum named width before considering numbered headers.
 * If names do not fit, uses numbered headers in portrait if ideal widths fit, otherwise landscape.
 * Numbered landscape does not guarantee the nominal minimum column widths.
 */
export function doorListLayout({
  sessionNames,
  includeEmail,
  fieldCount,
}: DoorListLayoutInput): DoorListLayout {
  const idealColumnsMm = columnsMm(IDEAL_COLUMN_MM, includeEmail, fieldCount);
  const minimumColumnsMm = columnsMm(MINIMUM_COLUMN_MM, includeEmail, fieldCount);

  const namedMm =
    namedSessionMm(sessionNames) ?? (sessionNames.length === 1 ? NAMED_SESSION_MAX_MM : null);

  if (namedMm !== null) {
    const namedSessionsMm = sessionNames.length * namedMm;

    if (idealColumnsMm + namedSessionsMm <= DOOR_LIST_PAGE_WIDTH_MM.portrait) {
      return { orientation: "portrait", sessionMm: namedMm, sessionHeaders: "names" };
    }

    if (minimumColumnsMm + namedSessionsMm <= DOOR_LIST_PAGE_WIDTH_MM.landscape) {
      return { orientation: "landscape", sessionMm: namedMm, sessionHeaders: "names" };
    }
  }

  return {
    orientation:
      idealColumnsMm + sessionNames.length * NUMBERED_SESSION_MM <= DOOR_LIST_PAGE_WIDTH_MM.portrait
        ? "portrait"
        : "landscape",
    sessionMm: NUMBERED_SESSION_MM,
    sessionHeaders: "numbers",
  };
}

/**
 * Allocates the width left after session columns to the name and enabled email and Participant Field
 * columns. Shrinks their minimum widths proportionally or distributes surplus by column weight.
 */
export function doorListColumnWidthsMm({
  layout,
  sessionCount,
  includeEmail,
  fieldCount,
}: {
  layout: DoorListLayout;
  sessionCount: number;
  includeEmail: boolean;
  fieldCount: number;
}) {
  const availableMm = DOOR_LIST_PAGE_WIDTH_MM[layout.orientation] - sessionCount * layout.sessionMm;
  const minimumMm = columnsMm(MINIMUM_COLUMN_MM, includeEmail, fieldCount);
  const scale = Math.min(1, availableMm / minimumMm);
  const extraMm = Math.max(0, availableMm - minimumMm);
  const totalWeight = columnsMm(COLUMN_WEIGHT, includeEmail, fieldCount);

  return {
    nameMm: MINIMUM_COLUMN_MM.name * scale + (extraMm * COLUMN_WEIGHT.name) / totalWeight,
    emailMm: MINIMUM_COLUMN_MM.email * scale + (extraMm * COLUMN_WEIGHT.email) / totalWeight,
    fieldMm: MINIMUM_COLUMN_MM.field * scale + (extraMm * COLUMN_WEIGHT.field) / totalWeight,
  };
}

/**
 * Prints checked boxes as “Yes” and unchecked or missing answers as blank. Formats parseable phone
 * numbers internationally and leaves others unchanged. Uses the first select option matching the
 * stored ID, even if removed, or falls back to the stored label.
 */
export function formatDoorListAnswer(
  value: ParticipantAnswerValue | undefined,
  options?: ParticipantFieldOption[],
): string {
  if (value === true) return "Yes";

  if (value === false || value === null || value === undefined) return "";

  if (isPhoneAnswer(value)) return phoneAnswerDisplay(value);

  if (isSelectAnswer(value)) return selectAnswerLabel(options, value);

  return value;
}

/** Appends `-door-list.pdf` to the Event name's ASCII slug, or uses `door-list.pdf` if empty. */
export function doorListPdfFilename(eventName: string): string {
  return eventPdfFilename(eventName, "door-list");
}

function doorListCellMaxChars(widthMm: number): number {
  return Math.max(8, Math.floor((widthMm - 3) * 0.55));
}

function doorListCellLineCount(text: string, widthMm: number): number {
  const maxChars = doorListCellMaxChars(widthMm);

  return text.split("\n").reduce((lineCount, line) => {
    return lineCount + Math.max(1, Math.ceil(textWidthUnits(line) / maxChars));
  }, 0);
}

/** Estimates one-line fit from the cell width in millimetres and explicit newlines, not font metrics. */
export function doorListTextFitsOnOneLine(text: string, widthMm: number): boolean {
  return doorListCellLineCount(text, widthMm) === 1;
}

/** Flags a formatted answer for the appendix if it exceeds 500 UTF-16 code units or 30 estimated lines at this width. */
export function doorListAnswerNeedsAppendix(answer: string, widthMm: number): boolean {
  return answer.length > 500 || doorListCellLineCount(answer, widthMm) > 30;
}

/**
 * Inserts breaks at grapheme boundaries inside overlong words using the cell width in millimetres.
 * Preserves existing whitespace and leaves ordinary word wrapping to the PDF renderer.
 */
export function wrapDoorListCellText(text: string, widthMm: number): string {
  const maxUnits = doorListCellMaxChars(widthMm);

  return text
    .split(/(\s+)/)
    .map((part) => {
      if (part.trim() === "" || textWidthUnits(part) <= maxUnits) return part;
      const lines = [""];
      let lineUnits = 0;

      for (const grapheme of graphemes(part)) {
        const units = graphemeWidthUnits(grapheme);

        if (lineUnits + units > maxUnits && lineUnits > 0) {
          lines.push("");
          lineUnits = 0;
        }

        lines[lines.length - 1] += grapheme;
        lineUnits += units;
      }

      return lines.join("\n");
    })
    .join("");
}

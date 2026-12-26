import { Effect } from "effect";
import { DEFAULT_BADGE_FONT_FAMILY } from "@/shared/badge-config";
import { loadBadgeTextMeasurer } from "@/features/badges/badge-text-metrics";
import type {
  BadgeFontError,
  BadgeFontRun,
  BadgeFontStyle,
} from "@/features/badges/badge-text-metrics";
import type { DoorListPdfDocumentProps } from "@/features/door-list/pdf/door-list-document";
import { formatDoorListAnswer } from "@/shared/door-list";

/** Makes door-list text drawable and splits drawable text into runs of one font each. */
export type DoorListFonts = {
  drawableText: (text: string) => string;
  fontRuns: (text: string) => BadgeFontRun[];
};

/** Every weight of a font has the same characters, so checking the weight names print in covers the rest. */
const DOOR_LIST_FONT: BadgeFontStyle = { fontFamily: DEFAULT_BADGE_FONT_FAMILY, fontWeight: 600 };

function doorListTexts(props: DoorListPdfDocumentProps): string[] {
  return [
    props.eventName,
    props.eventDates,
    props.generatedAt,
    ...props.sessions.map((session) => session.name),
    ...props.fields.map((field) => field.label),
    ...props.participants.flatMap((participant) => [
      participant.attendeeName,
      ...(props.includeEmail ? [participant.attendeeEmail] : []),
      ...props.fields.map((field) =>
        formatDoorListAnswer(participant.fieldValues[field._id]?.value, field.options),
      ),
    ]),
  ];
}

/**
 * Loads the fonts a door list's text needs. react-pdf queues a font load per family for every text
 * node, so giving each node every family overflows `Promise.all` once a door list reaches about
 * 10,000 participants: give a node only the families in its `fontRuns`.
 */
export const loadDoorListFonts = Effect.fnUntraced(function* (
  props: DoorListPdfDocumentProps,
  loadMeasurer: typeof loadBadgeTextMeasurer = loadBadgeTextMeasurer,
): Effect.fn.Return<DoorListFonts, BadgeFontError> {
  const measurer = yield* loadMeasurer([{ ...DOOR_LIST_FONT, texts: doorListTexts(props) }]);

  return {
    drawableText: (text) => measurer.drawableText(text, DOOR_LIST_FONT),
    fontRuns: (text) => measurer.fontRuns(text, DOOR_LIST_FONT),
  };
});

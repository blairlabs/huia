import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Id } from "@/convex/_generated/dataModel";
import { PdfText } from "@/features/badges/pdf/pdf-text";
import type { DoorListFonts } from "@/features/door-list/pdf/door-list-fonts";
import { TICKET_RESTRICTION_LABELS } from "@/features/tickets/ticket-restriction-labels";
import { DEFAULT_BADGE_FONT_FAMILY } from "@/shared/badge-config";
import { mmToPt } from "@/shared/badge-geometry";
import {
  DOOR_LIST_PAGE_WIDTH_MM,
  doorListAnswerNeedsAppendix,
  doorListColumnWidthsMm,
  doorListLayout,
  doorListTextFitsOnOneLine,
  formatDoorListAnswer,
  wrapDoorListCellText,
} from "@/shared/door-list";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";
import type { ParticipantFieldOption } from "@/shared/participant-fields";

/** Check-in session shown as a checkbox column on the door list. */
export type DoorListPdfSession = {
  id: string;
  name: string;
};

/** Participant Field shown as a column on the door list, with its label and select options. */
export type DoorListPdfField = {
  _id: Id<"participantFields">;
  label: string;
  options?: ParticipantFieldOption[];
};

/** Participant row for the door-list PDF, including field answers and Ticket restriction. */
export type DoorListPdfParticipant = {
  _id: string;
  attendeeName: string;
  attendeeEmail: string;
  fieldValues: Record<string, { value: ParticipantAnswerValue }>;
  ticketRestriction: { kind: "suspended" | "void" } | null;
};

/** Inputs for the door-list PDF: Event header details, live sessions, optional columns, and Participants. */
export type DoorListPdfDocumentProps = {
  eventName: string;
  eventDates: string;
  generatedAt: string;
  sessions: DoorListPdfSession[];
  fields: DoorListPdfField[];
  includeEmail: boolean;
  participants: DoorListPdfParticipant[];
};

/** Document inputs plus the fonts loaded for their text. */
export type DoorListPdfDocumentPropsWithFonts = DoorListPdfDocumentProps & { fonts: DoorListFonts };

const COLORS = {
  ink: "#18181b",
  muted: "#52525b",
  tableHeader: "#f4f4f5",
  rowBorder: "#a1a1aa",
  sessionBorder: "#d4d4d8",
  warningBackground: "#fff7eb",
  warningInk: "#bb4d00",
  errorBackground: "#ffeeef",
  errorInk: "#c10007",
} as const;

const NO_BREAKS_INSIDE_WORDS = 10_000;

const styles = StyleSheet.create({
  page: {
    paddingTop: mmToPt(8),
    paddingHorizontal: mmToPt(10),
    paddingBottom: mmToPt(13),
    fontSize: 8,
    color: COLORS.ink,
  },
  pageHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: mmToPt(4),
    marginBottom: mmToPt(2),
  },
  eventName: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: 700,
  },
  participantCount: {
    fontSize: 7,
    color: COLORS.muted,
  },
  sessionKey: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: mmToPt(3),
    rowGap: mmToPt(0.5),
    marginBottom: mmToPt(2),
    fontSize: 6.5,
    color: COLORS.muted,
  },
  sessionKeyNumber: {
    fontWeight: 700,
    color: COLORS.ink,
  },
  tableHeader: {
    flexDirection: "row",
    borderTopWidth: 0.8,
    borderBottomWidth: 0.8,
    borderColor: COLORS.ink,
    backgroundColor: COLORS.tableHeader,
    minHeight: mmToPt(7),
    alignItems: "stretch",
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderColor: COLORS.rowBorder,
    minHeight: mmToPt(8),
    alignItems: "stretch",
  },
  cell: {
    paddingHorizontal: mmToPt(1.5),
    paddingVertical: mmToPt(1.5),
    justifyContent: "center",
  },
  columnDivider: {
    borderLeftWidth: 0.5,
    borderColor: COLORS.sessionBorder,
  },
  sessionCell: {
    alignItems: "center",
  },
  headerText: {
    fontSize: 7,
    fontWeight: 700,
  },
  sessionHeaderText: {
    fontSize: 6.5,
    fontWeight: 700,
    textAlign: "center",
  },
  nameInline: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: mmToPt(1.5),
  },
  nameStacked: {
    alignItems: "flex-start",
    rowGap: mmToPt(0.8),
  },
  nameText: {
    fontSize: 8.5,
    fontWeight: 600,
  },
  bodyText: {
    fontSize: 8,
  },
  checkbox: {
    width: mmToPt(4),
    height: mmToPt(4),
    borderWidth: 0.8,
    borderColor: COLORS.ink,
  },
  restrictionBadge: {
    borderRadius: 3,
    paddingHorizontal: 2.5,
    paddingVertical: 1,
  },
  suspendedBadge: {
    backgroundColor: COLORS.warningBackground,
    color: COLORS.warningInk,
  },
  voidBadge: {
    backgroundColor: COLORS.errorBackground,
    color: COLORS.errorInk,
  },
  restrictionText: {
    fontSize: 6.5,
    fontWeight: 500,
  },
  appendixTitle: {
    marginTop: mmToPt(5),
    fontSize: 10,
    fontWeight: 700,
    marginBottom: mmToPt(2),
  },
  /** Space above, not below: at a page break the paginator leaves a top margin behind but carries a bottom margin over. */
  appendixItem: {
    marginTop: mmToPt(3),
  },
  appendixLabel: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: mmToPt(2),
    marginBottom: mmToPt(1),
    fontSize: 8,
  },
  appendixParticipant: {
    fontWeight: 700,
  },
  appendixField: {
    color: COLORS.muted,
  },
  emptyState: {
    paddingVertical: mmToPt(8),
    textAlign: "center",
    color: COLORS.muted,
  },
  pageFooter: {
    position: "absolute",
    left: mmToPt(10),
    right: mmToPt(10),
    bottom: mmToPt(6),
    flexDirection: "row",
    justifyContent: "space-between",
    columnGap: mmToPt(4),
    fontSize: 7,
    color: COLORS.muted,
  },
  footerDetails: {
    flexDirection: "row",
    flexShrink: 1,
    columnGap: mmToPt(4),
  },
});

/** One drawable string, in only the fonts that string needs. */
function DoorListText({
  fonts,
  children,
  style,
  hyphenationPenalty,
}: {
  fonts: DoorListFonts;
  children: string;
  style?: (typeof styles)[keyof typeof styles];
  hyphenationPenalty?: number;
}) {
  return (
    <PdfText
      runs={fonts.fontRuns(children)}
      style={style}
      hyphenationPenalty={hyphenationPenalty}
    />
  );
}

function DoorListRestrictionBadge({
  fonts,
  restriction,
}: {
  fonts: DoorListFonts;
  restriction: DoorListPdfParticipant["ticketRestriction"];
}) {
  if (!restriction) return null;

  return (
    <View
      style={[
        styles.restrictionBadge,
        restriction.kind === "void" ? styles.voidBadge : styles.suspendedBadge,
      ]}
    >
      <DoorListText fonts={fonts} style={styles.restrictionText}>
        {TICKET_RESTRICTION_LABELS[restriction.kind]}
      </DoorListText>
    </View>
  );
}

function DoorListNameCell({
  fonts,
  participant,
  widthMm,
}: {
  fonts: DoorListFonts;
  participant: DoorListPdfParticipant;
  widthMm: number;
}) {
  const restriction = participant.ticketRestriction;

  const inline =
    !restriction ||
    doorListTextFitsOnOneLine(
      `${participant.attendeeName} ${TICKET_RESTRICTION_LABELS[restriction.kind]}`,
      widthMm,
    );

  return (
    <View style={[styles.cell, { width: mmToPt(widthMm) }]}>
      <View style={inline ? styles.nameInline : styles.nameStacked}>
        <DoorListText
          fonts={fonts}
          hyphenationPenalty={NO_BREAKS_INSIDE_WORDS}
          style={styles.nameText}
        >
          {wrapDoorListCellText(participant.attendeeName, widthMm)}
        </DoorListText>
        <DoorListRestrictionBadge fonts={fonts} restriction={restriction} />
      </View>
    </View>
  );
}

function FlexibleCell({
  fonts,
  header,
  divider = true,
  widthMm,
  children,
}: {
  fonts: DoorListFonts;
  header?: boolean;
  divider?: boolean;
  widthMm: number;
  children: string;
}) {
  return (
    <View style={[styles.cell, divider ? styles.columnDivider : {}, { width: mmToPt(widthMm) }]}>
      <DoorListText
        fonts={fonts}
        hyphenationPenalty={NO_BREAKS_INSIDE_WORDS}
        style={header ? styles.headerText : styles.bodyText}
      >
        {wrapDoorListCellText(children, widthMm)}
      </DoorListText>
    </View>
  );
}

function SessionCell({
  fonts,
  widthMm,
  header,
  label,
}: {
  fonts: DoorListFonts;
  widthMm: number;
  header?: boolean;
  label?: string;
}) {
  return (
    <View
      style={[styles.cell, styles.columnDivider, styles.sessionCell, { width: mmToPt(widthMm) }]}
    >
      {header ? (
        <DoorListText
          fonts={fonts}
          hyphenationPenalty={NO_BREAKS_INSIDE_WORDS}
          style={styles.sessionHeaderText}
        >
          {wrapDoorListCellText(label ?? "", widthMm)}
        </DoorListText>
      ) : (
        <View style={styles.checkbox} />
      )}
    </View>
  );
}

/**
 * Render the door-list PDF with checkbox columns for each session and an appendix for answers too long for their column.
 *
 * The header and footer are the Page `layout`, so react-pdf does not lay out the remaining rows again after each page.
 * Rows and appendix notes are direct page children: the paginator cannot split a column tens of thousands of points
 * tall (https://github.com/diegomura/react-pdf/issues/3611).
 */
export function DoorListPdfDocument({ fonts, ...props }: DoorListPdfDocumentPropsWithFonts) {
  const { includeEmail } = props;
  const eventName = fonts.drawableText(props.eventName);
  const eventDates = fonts.drawableText(props.eventDates);
  const generatedAt = fonts.drawableText(props.generatedAt);

  const sessions = props.sessions.map((session) => ({
    ...session,
    name: fonts.drawableText(session.name),
  }));

  const fields = props.fields.map((field) => ({
    ...field,
    label: fonts.drawableText(field.label),
  }));

  const participants = props.participants.map((participant) => ({
    ...participant,
    attendeeName: fonts.drawableText(participant.attendeeName),
    attendeeEmail: fonts.drawableText(participant.attendeeEmail),
  }));

  function answerText(participant: DoorListPdfParticipant, field: DoorListPdfField): string {
    return fonts.drawableText(
      formatDoorListAnswer(participant.fieldValues[field._id]?.value, field.options),
    );
  }

  const layout = doorListLayout({
    sessionNames: sessions.map((session) => session.name),
    includeEmail,
    fieldCount: fields.length,
  });

  const columnWidths = doorListColumnWidthsMm({
    layout,
    sessionCount: sessions.length,
    includeEmail,
    fieldCount: fields.length,
  });

  const numberedSessions = layout.sessionHeaders === "numbers";
  const participantLabel = participants.length === 1 ? "participant" : "participants";

  const appendixNotes = participants.flatMap((participant) =>
    fields.flatMap((field) => {
      const answer = answerText(participant, field);

      return doorListAnswerNeedsAppendix(answer, columnWidths.fieldMm)
        ? [{ key: `${participant._id}:${field._id}`, participant, field, answer }]
        : [];
    }),
  );

  const appendixNoteNumbers = new Map(appendixNotes.map((note, index) => [note.key, index + 1]));

  function answerForCell(participant: DoorListPdfParticipant, field: DoorListPdfField): string {
    const noteNumber = appendixNoteNumbers.get(`${participant._id}:${field._id}`);

    if (noteNumber) return `See note ${noteNumber}`;

    return answerText(participant, field);
  }

  const header = (
    <View>
      <View style={styles.pageHeader}>
        <DoorListText
          fonts={fonts}
          hyphenationPenalty={NO_BREAKS_INSIDE_WORDS}
          style={styles.eventName}
        >
          {eventName}
        </DoorListText>
        <DoorListText fonts={fonts} style={styles.participantCount}>
          {`${participants.length} ${participantLabel}`}
        </DoorListText>
      </View>
      {numberedSessions ? (
        <View style={styles.sessionKey}>
          {sessions.map((session, index) => (
            <Text key={session.id} style={{ fontFamily: DEFAULT_BADGE_FONT_FAMILY }}>
              <Text style={styles.sessionKeyNumber}>{index + 1}</Text>{" "}
              <DoorListText fonts={fonts}>{session.name}</DoorListText>
            </Text>
          ))}
        </View>
      ) : null}
      <View style={styles.tableHeader}>
        <FlexibleCell fonts={fonts} header divider={false} widthMm={columnWidths.nameMm}>
          Name
        </FlexibleCell>
        {sessions.map((session, index) => (
          <SessionCell
            fonts={fonts}
            key={session.id}
            header
            widthMm={layout.sessionMm}
            label={numberedSessions ? String(index + 1) : session.name}
          />
        ))}
        {includeEmail ? (
          <FlexibleCell fonts={fonts} header widthMm={columnWidths.emailMm}>
            Email
          </FlexibleCell>
        ) : null}
        {fields.map((field) => (
          <FlexibleCell fonts={fonts} key={field._id} header widthMm={columnWidths.fieldMm}>
            {field.label}
          </FlexibleCell>
        ))}
      </View>
    </View>
  );

  return (
    <Document title={props.eventName}>
      <Page
        size="A4"
        orientation={layout.orientation}
        style={styles.page}
        layout={({ children, pageNumber, totalPages }) => (
          <>
            {header}
            {children}
            <View style={styles.pageFooter}>
              <View style={styles.footerDetails}>
                <DoorListText fonts={fonts}>{eventDates}</DoorListText>
                <DoorListText fonts={fonts}>{`Generated ${generatedAt}`}</DoorListText>
              </View>
              <DoorListText
                fonts={fonts}
              >{`Page ${pageNumber ?? 1} of ${totalPages ?? 1}`}</DoorListText>
            </View>
          </>
        )}
      >
        {participants.length === 0 ? (
          <DoorListText fonts={fonts} style={styles.emptyState}>
            No participants are registered.
          </DoorListText>
        ) : (
          participants.map((participant) => (
            <View key={participant._id} style={styles.row} wrap={false}>
              <DoorListNameCell
                fonts={fonts}
                participant={participant}
                widthMm={columnWidths.nameMm}
              />
              {sessions.map((session) => (
                <SessionCell fonts={fonts} key={session.id} widthMm={layout.sessionMm} />
              ))}
              {includeEmail ? (
                <FlexibleCell fonts={fonts} widthMm={columnWidths.emailMm}>
                  {participant.attendeeEmail}
                </FlexibleCell>
              ) : null}
              {fields.map((field) => (
                <FlexibleCell fonts={fonts} key={field._id} widthMm={columnWidths.fieldMm}>
                  {answerForCell(participant, field)}
                </FlexibleCell>
              ))}
            </View>
          ))
        )}

        {appendixNotes.length > 0 ? (
          <DoorListText fonts={fonts} style={styles.appendixTitle}>
            Long answers
          </DoorListText>
        ) : null}
        {appendixNotes.map((note, index) => (
          <View key={note.key} style={index === 0 ? {} : styles.appendixItem}>
            <View style={styles.appendixLabel}>
              <DoorListText fonts={fonts} style={styles.appendixParticipant}>
                {`${index + 1}. ${note.participant.attendeeName}`}
              </DoorListText>
              <DoorListText fonts={fonts} style={styles.appendixField}>
                {note.field.label}
              </DoorListText>
            </View>
            <DoorListText
              fonts={fonts}
              hyphenationPenalty={NO_BREAKS_INSIDE_WORDS}
              style={styles.bodyText}
            >
              {wrapDoorListCellText(note.answer, DOOR_LIST_PAGE_WIDTH_MM[layout.orientation])}
            </DoorListText>
          </View>
        ))}
      </Page>
    </Document>
  );
}

import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Id } from "@/convex/_generated/dataModel";
import { badgeFontFamiliesPdf } from "@/features/badges/badge-font-css";
import { registerBadgeFonts } from "@/features/badges/pdf/badge-fonts";
import { TICKET_RESTRICTION_LABELS } from "@/features/tickets/ticket-restriction-labels";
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

registerBadgeFonts();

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
const fontFamily = badgeFontFamiliesPdf("Geist");

const styles = StyleSheet.create({
  page: {
    paddingTop: mmToPt(8),
    paddingHorizontal: mmToPt(10),
    paddingBottom: mmToPt(13),
    fontFamily,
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
  appendix: {
    marginTop: mmToPt(5),
  },
  appendixTitle: {
    fontSize: 10,
    fontWeight: 700,
    marginBottom: mmToPt(2),
  },
  appendixItem: {
    marginBottom: mmToPt(3),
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

function DoorListRestrictionBadge({
  restriction,
}: {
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
      <Text style={styles.restrictionText}>{TICKET_RESTRICTION_LABELS[restriction.kind]}</Text>
    </View>
  );
}

function DoorListNameCell({
  participant,
  widthMm,
}: {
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
        <Text hyphenationPenalty={NO_BREAKS_INSIDE_WORDS} style={styles.nameText}>
          {wrapDoorListCellText(participant.attendeeName, widthMm)}
        </Text>
        <DoorListRestrictionBadge restriction={restriction} />
      </View>
    </View>
  );
}

function FlexibleCell({
  header,
  divider = true,
  widthMm,
  children,
}: {
  header?: boolean;
  divider?: boolean;
  widthMm: number;
  children: string;
}) {
  return (
    <View style={[styles.cell, divider ? styles.columnDivider : {}, { width: mmToPt(widthMm) }]}>
      <Text
        hyphenationPenalty={NO_BREAKS_INSIDE_WORDS}
        style={header ? styles.headerText : styles.bodyText}
      >
        {wrapDoorListCellText(children, widthMm)}
      </Text>
    </View>
  );
}

function SessionCell({
  widthMm,
  header,
  label,
}: {
  widthMm: number;
  header?: boolean;
  label?: string;
}) {
  return (
    <View
      style={[styles.cell, styles.columnDivider, styles.sessionCell, { width: mmToPt(widthMm) }]}
    >
      {header ? (
        <Text hyphenationPenalty={NO_BREAKS_INSIDE_WORDS} style={styles.sessionHeaderText}>
          {label ? wrapDoorListCellText(label, widthMm) : label}
        </Text>
      ) : (
        <View style={styles.checkbox} />
      )}
    </View>
  );
}

/** Render the door-list PDF with checkbox columns for each session and an appendix for answers too long for their column. */
export function DoorListPdfDocument({
  eventName,
  eventDates,
  generatedAt,
  sessions,
  fields,
  includeEmail,
  participants,
}: DoorListPdfDocumentProps) {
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
      const answer = formatDoorListAnswer(participant.fieldValues[field._id]?.value, field.options);

      return doorListAnswerNeedsAppendix(answer, columnWidths.fieldMm)
        ? [{ key: `${participant._id}:${field._id}`, participant, field, answer }]
        : [];
    }),
  );

  const appendixNoteNumbers = new Map(appendixNotes.map((note, index) => [note.key, index + 1]));

  function answerForCell(participant: DoorListPdfParticipant, field: DoorListPdfField): string {
    const noteNumber = appendixNoteNumbers.get(`${participant._id}:${field._id}`);

    if (noteNumber) return `See note ${noteNumber}`;

    return formatDoorListAnswer(participant.fieldValues[field._id]?.value, field.options);
  }

  return (
    <Document title={eventName}>
      <Page size="A4" orientation={layout.orientation} style={styles.page}>
        <View fixed>
          <View style={styles.pageHeader}>
            <Text hyphenationPenalty={NO_BREAKS_INSIDE_WORDS} style={styles.eventName}>
              {eventName}
            </Text>
            <Text style={styles.participantCount}>
              {participants.length} {participantLabel}
            </Text>
          </View>
          {numberedSessions ? (
            <View style={styles.sessionKey}>
              {sessions.map((session, index) => (
                <Text key={session.id}>
                  <Text style={styles.sessionKeyNumber}>{index + 1}</Text> {session.name}
                </Text>
              ))}
            </View>
          ) : null}
          <View style={styles.tableHeader}>
            <FlexibleCell header divider={false} widthMm={columnWidths.nameMm}>
              Name
            </FlexibleCell>
            {sessions.map((session, index) => (
              <SessionCell
                key={session.id}
                header
                widthMm={layout.sessionMm}
                label={numberedSessions ? String(index + 1) : session.name}
              />
            ))}
            {includeEmail ? (
              <FlexibleCell header widthMm={columnWidths.emailMm}>
                Email
              </FlexibleCell>
            ) : null}
            {fields.map((field) => (
              <FlexibleCell key={field._id} header widthMm={columnWidths.fieldMm}>
                {field.label}
              </FlexibleCell>
            ))}
          </View>
        </View>

        {participants.length === 0 ? (
          <Text style={styles.emptyState}>No participants are registered.</Text>
        ) : (
          participants.map((participant) => (
            <View key={participant._id} style={styles.row} wrap={false}>
              <DoorListNameCell participant={participant} widthMm={columnWidths.nameMm} />
              {sessions.map((session) => (
                <SessionCell key={session.id} widthMm={layout.sessionMm} />
              ))}
              {includeEmail ? (
                <FlexibleCell widthMm={columnWidths.emailMm}>
                  {participant.attendeeEmail}
                </FlexibleCell>
              ) : null}
              {fields.map((field) => (
                <FlexibleCell key={field._id} widthMm={columnWidths.fieldMm}>
                  {answerForCell(participant, field)}
                </FlexibleCell>
              ))}
            </View>
          ))
        )}

        {appendixNotes.length > 0 ? (
          <View style={styles.appendix}>
            <Text style={styles.appendixTitle}>Long answers</Text>
            {appendixNotes.map((note, index) => (
              <View key={note.key} style={styles.appendixItem}>
                <View style={styles.appendixLabel}>
                  <Text style={styles.appendixParticipant}>
                    {index + 1}. {note.participant.attendeeName}
                  </Text>
                  <Text style={styles.appendixField}>{note.field.label}</Text>
                </View>
                <Text hyphenationPenalty={NO_BREAKS_INSIDE_WORDS} style={styles.bodyText}>
                  {wrapDoorListCellText(note.answer, DOOR_LIST_PAGE_WIDTH_MM[layout.orientation])}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <View fixed style={styles.pageFooter}>
          <View style={styles.footerDetails}>
            <Text>{eventDates}</Text>
            <Text>Generated {generatedAt}</Text>
          </View>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Id } from "@/convex/_generated/dataModel";
import { badgeFontFamiliesPdf } from "@/features/badges/badge-font-css";
import { mmToPt } from "@/shared/badge-geometry";
import { DOOR_LIST_PDF_COLORS } from "@/shared/door-list-pdf-colors";
import {
  doorListAnswerNeedsAppendix,
  doorListOrientation,
  formatDoorListAnswer,
  wrapDoorListCellText,
} from "@/shared/door-list";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";

export type DoorListPdfSession = {
  id: string;
  name: string;
};

export type DoorListPdfField = {
  _id: Id<"participantFields">;
  label: string;
};

export type DoorListPdfParticipant = {
  _id: string;
  attendeeName: string;
  attendeeEmail: string;
  fieldValues: Record<string, { value: ParticipantAnswerValue }>;
  ticketRestriction: { kind: "suspended" | "void" } | null;
};

export type DoorListPdfDocumentProps = {
  eventName: string;
  generatedAt: string;
  sessions: DoorListPdfSession[];
  fields: DoorListPdfField[];
  includeEmail: boolean;
  participants: DoorListPdfParticipant[];
};

const PAGE_WIDTH_MM = { portrait: 190, landscape: 277 } as const;
const fontFamily = badgeFontFamiliesPdf("Geist");

const styles = StyleSheet.create({
  page: {
    paddingHorizontal: mmToPt(10),
    paddingBottom: mmToPt(13),
    fontFamily,
    fontSize: 8,
    color: DOOR_LIST_PDF_COLORS.ink,
  },
  pageHeader: {
    marginBottom: mmToPt(2),
  },
  title: {
    fontSize: 13,
    fontWeight: 700,
    marginBottom: mmToPt(1.5),
  },
  eventName: {
    fontSize: 10,
    fontWeight: 600,
    marginBottom: mmToPt(1),
  },
  metadata: {
    fontSize: 7,
    color: DOOR_LIST_PDF_COLORS.muted,
    marginBottom: mmToPt(1.5),
  },
  legend: {
    fontSize: 6.5,
    color: DOOR_LIST_PDF_COLORS.muted,
    marginBottom: mmToPt(2),
  },
  tableHeader: {
    flexDirection: "row",
    borderTopWidth: 0.8,
    borderBottomWidth: 0.8,
    borderColor: DOOR_LIST_PDF_COLORS.ink,
    backgroundColor: DOOR_LIST_PDF_COLORS.tableHeader,
    minHeight: mmToPt(7),
    alignItems: "stretch",
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderColor: DOOR_LIST_PDF_COLORS.rowBorder,
    minHeight: mmToPt(8),
    alignItems: "stretch",
  },
  cell: {
    paddingHorizontal: mmToPt(1.5),
    paddingVertical: mmToPt(1.5),
    justifyContent: "center",
  },
  sessionCell: {
    width: mmToPt(8),
    borderLeftWidth: 0.5,
    borderColor: DOOR_LIST_PDF_COLORS.sessionBorder,
    alignItems: "center",
  },
  headerText: {
    fontSize: 7,
    fontWeight: 700,
  },
  sessionHeaderText: {
    fontSize: 7,
    fontWeight: 700,
    textAlign: "center",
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
    borderColor: DOOR_LIST_PDF_COLORS.ink,
  },
  restrictionBadge: {
    alignSelf: "flex-start",
    borderRadius: 2,
    paddingHorizontal: mmToPt(1),
    paddingVertical: mmToPt(0.4),
    marginLeft: mmToPt(1),
  },
  nameContent: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
  },
  suspendedBadge: {
    backgroundColor: DOOR_LIST_PDF_COLORS.suspendedBackground,
    color: DOOR_LIST_PDF_COLORS.suspendedInk,
  },
  voidBadge: {
    backgroundColor: DOOR_LIST_PDF_COLORS.voidBackground,
    color: DOOR_LIST_PDF_COLORS.voidInk,
  },
  restrictionText: {
    fontSize: 6,
    fontWeight: 700,
    textTransform: "uppercase",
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
    fontSize: 8,
    fontWeight: 700,
    marginBottom: mmToPt(1),
  },
  emptyState: {
    paddingVertical: mmToPt(8),
    textAlign: "center",
    color: DOOR_LIST_PDF_COLORS.muted,
  },
  pageNumber: {
    position: "absolute",
    right: mmToPt(10),
    bottom: mmToPt(6),
    fontSize: 7,
    color: DOOR_LIST_PDF_COLORS.muted,
  },
});

type DoorListColumnWidths = { nameMm: number; emailMm: number; fieldMm: number };

function doorListColumnWidthsMm({
  orientation,
  sessionCount,
  includeEmail,
  fieldCount,
}: {
  orientation: "portrait" | "landscape";
  sessionCount: number;
  includeEmail: boolean;
  fieldCount: number;
}): DoorListColumnWidths {
  const availableMm = Math.max(30, PAGE_WIDTH_MM[orientation] - sessionCount * 8);
  const totalWeight = 1.2 + (includeEmail ? 1.4 : 0) + fieldCount * 1.5;

  return {
    nameMm: (availableMm * 1.2) / totalWeight,
    emailMm: (availableMm * 1.4) / totalWeight,
    fieldMm: (availableMm * 1.5) / totalWeight,
  };
}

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
      <Text style={styles.restrictionText}>{restriction.kind}</Text>
    </View>
  );
}

function FlexibleCell({
  header,
  widthMm,
  children,
}: {
  header?: boolean;
  widthMm: number;
  children: string;
}) {
  return (
    <View style={[styles.cell, { width: mmToPt(widthMm) }]}>
      <Text style={header ? styles.headerText : styles.bodyText}>
        {wrapDoorListCellText(children, widthMm)}
      </Text>
    </View>
  );
}

function SessionCell({ header, label }: { header?: boolean; label?: string }) {
  return (
    <View style={[styles.cell, styles.sessionCell]}>
      {header ? (
        <Text style={styles.sessionHeaderText}>{label}</Text>
      ) : (
        <View style={styles.checkbox} />
      )}
    </View>
  );
}

export function DoorListPdfDocument({
  eventName,
  generatedAt,
  sessions,
  fields,
  includeEmail,
  participants,
}: DoorListPdfDocumentProps) {
  const orientation = doorListOrientation({
    sessionCount: sessions.length,
    includeEmail,
    fieldCount: fields.length,
  });

  const columnWidths = doorListColumnWidthsMm({
    orientation,
    sessionCount: sessions.length,
    includeEmail,
    fieldCount: fields.length,
  });

  const legend = sessions.map((session, index) => `${index + 1}: ${session.name}`).join(" · ");
  const participantLabel = participants.length === 1 ? "participant" : "participants";

  const appendixNotes = participants.flatMap((participant) =>
    fields.flatMap((field) => {
      const answer = formatDoorListAnswer(participant.fieldValues[field._id]?.value);

      return doorListAnswerNeedsAppendix(answer, columnWidths.fieldMm)
        ? [{ key: `${participant._id}:${field._id}`, participant, field, answer }]
        : [];
    }),
  );

  const appendixNoteNumbers = new Map(appendixNotes.map((note, index) => [note.key, index + 1]));

  function answerForCell(participant: DoorListPdfParticipant, field: DoorListPdfField): string {
    const noteNumber = appendixNoteNumbers.get(`${participant._id}:${field._id}`);

    if (noteNumber) return `See note ${noteNumber}`;

    return formatDoorListAnswer(participant.fieldValues[field._id]?.value);
  }

  return (
    <Document>
      <Page size="A4" orientation={orientation} style={[styles.page, { paddingTop: mmToPt(10) }]}>
        <View fixed style={styles.pageHeader}>
          <Text style={styles.title}>Door list</Text>
          <Text style={styles.eventName}>{eventName}</Text>
          <Text style={styles.metadata}>
            Generated {generatedAt} · {participants.length} {participantLabel}
          </Text>
          {legend ? <Text style={styles.legend}>{legend}</Text> : null}
          <View style={styles.tableHeader}>
            <FlexibleCell header widthMm={columnWidths.nameMm}>
              Name
            </FlexibleCell>
            {sessions.map((session, index) => (
              <SessionCell key={session.id} header label={String(index + 1)} />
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
              <View style={[styles.cell, { width: mmToPt(columnWidths.nameMm) }]}>
                <View style={styles.nameContent}>
                  <Text style={styles.nameText}>
                    {wrapDoorListCellText(participant.attendeeName, columnWidths.nameMm)}
                  </Text>
                  <DoorListRestrictionBadge restriction={participant.ticketRestriction} />
                </View>
              </View>
              {sessions.map((session) => (
                <SessionCell key={session.id} />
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
                <Text style={styles.appendixLabel}>
                  {index + 1}. {note.participant.attendeeName} · {note.field.label}
                </Text>
                <Text style={styles.bodyText}>
                  {wrapDoorListCellText(note.answer, PAGE_WIDTH_MM[orientation])}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text
          fixed
          style={styles.pageNumber}
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
        />
      </Page>
    </Document>
  );
}

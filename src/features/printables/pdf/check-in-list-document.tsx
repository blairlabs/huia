import { Document, Page, Polyline, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { CheckInListEntry, CheckInListField } from "@/features/printables/check-in-list";
import { badgeFontFamiliesPdf } from "@/features/printables/badge-font-css";
import { registerBadgeFonts } from "@/features/printables/pdf/badge-fonts";

registerBadgeFonts();

const ZINC = {
  950: "#09090b",
  700: "#3f3f46",
  600: "#52525b",
  500: "#71717a",
  300: "#d4d4d8",
  200: "#e4e4e7",
  100: "#f4f4f5",
};

const PAGE_PADDING_X = 32;

const styles = StyleSheet.create({
  page: {
    paddingTop: 30,
    paddingBottom: 44,
    paddingHorizontal: PAGE_PADDING_X,
    fontFamily: badgeFontFamiliesPdf("IBM Plex Sans"),
    fontSize: 9,
    color: ZINC[950],
  },
  accentBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 4,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  organisation: {
    fontSize: 8,
    fontWeight: 500,
    color: ZINC[500],
    marginBottom: 3,
  },
  eventName: {
    fontSize: 17,
    fontWeight: 600,
    marginBottom: 3,
  },
  eventMeta: {
    fontSize: 9,
    color: ZINC[600],
  },
  summary: {
    alignItems: "flex-end",
  },
  title: {
    fontSize: 11,
    fontWeight: 600,
    marginBottom: 3,
  },
  summaryText: {
    fontSize: 9,
    color: ZINC[600],
  },
  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 24,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: ZINC[100],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    height: 25,
    borderBottomWidth: 0.75,
    borderColor: ZINC[200],
  },
  cell: {
    paddingHorizontal: 5,
    maxLines: 1,
    textOverflow: "ellipsis",
  },
  headerCell: {
    fontSize: 8,
    fontWeight: 500,
    color: ZINC[700],
    maxLines: 2,
  },
  tick: {
    width: 28,
    alignItems: "center",
  },
  tickBox: {
    width: 12,
    height: 12,
    borderRadius: 3,
    borderWidth: 1.25,
    borderColor: ZINC[600],
  },
  tickBoxChecked: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ZINC[950],
    borderColor: ZINC[950],
  },
  name: {
    width: 170,
    fontSize: 9.5,
    fontWeight: 600,
  },
  email: {
    width: 190,
    fontSize: 8.5,
    color: ZINC[600],
  },
  field: {
    flexGrow: 1,
    flexBasis: 0,
    fontSize: 8.5,
    maxLines: 2,
  },
  empty: {
    paddingVertical: 24,
    textAlign: "center",
    color: ZINC[500],
  },
  footer: {
    position: "absolute",
    bottom: 18,
    left: PAGE_PADDING_X,
    right: PAGE_PADDING_X,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 6,
    borderTopWidth: 0.75,
    borderColor: ZINC[200],
    fontSize: 7.5,
    color: ZINC[500],
  },
});

function TickBox({ checked }: { checked: boolean }) {
  if (!checked) return <View style={styles.tickBox} />;

  return (
    <View style={[styles.tickBox, styles.tickBoxChecked]}>
      <Svg width={8} height={8} viewBox="0 0 8 8">
        <Polyline points="1.2,4.2 3.2,6.1 6.8,1.9" stroke="#ffffff" strokeWidth={1.4} fill="none" />
      </Svg>
    </View>
  );
}

function ColumnHeaders({ fields }: { fields: readonly CheckInListField[] }) {
  return (
    <View style={styles.tableHeader} fixed>
      <View style={styles.tick} />
      <Text style={[styles.cell, styles.headerCell, styles.name]}>Name</Text>
      <Text style={[styles.cell, styles.headerCell, styles.email]}>Email</Text>
      {fields.map((field) => (
        <Text key={field._id} style={[styles.cell, styles.field, styles.headerCell]}>
          {field.label}
        </Text>
      ))}
    </View>
  );
}

function ParticipantRow({
  entry,
  fields,
}: {
  entry: CheckInListEntry;
  fields: readonly CheckInListField[];
}) {
  return (
    <View style={styles.row} wrap={false}>
      <View style={styles.tick}>
        <TickBox checked={entry.checkedIn} />
      </View>
      <Text style={[styles.cell, styles.name]}>{entry.name}</Text>
      <Text style={[styles.cell, styles.email]}>{entry.email}</Text>
      {fields.map((field, index) => (
        <Text key={field._id} style={[styles.cell, styles.field]}>
          {entry.answers[index] ?? ""}
        </Text>
      ))}
    </View>
  );
}

function participantCountLabel(count: number): string {
  return `${count} ${count === 1 ? "participant" : "participants"}`;
}

export function CheckInListDocument({
  organisationName,
  accentColor,
  eventName,
  eventDates,
  location,
  generatedAtLabel,
  fields,
  entries,
}: {
  organisationName: string;
  accentColor: string | null;
  eventName: string;
  eventDates: string;
  location: string | null;
  generatedAtLabel: string;
  fields: readonly CheckInListField[];
  entries: readonly CheckInListEntry[];
}) {
  const checkedInCount = entries.filter((entry) => entry.checkedIn).length;
  const eventMeta = [eventDates, location].filter(Boolean).join("  ·  ");

  return (
    <Document title={`${eventName} check-in list`} author={organisationName}>
      <Page size="A4" orientation="landscape" style={styles.page}>
        <View style={[styles.accentBar, { backgroundColor: accentColor ?? ZINC[950] }]} fixed />

        <View style={styles.header} fixed>
          <View>
            {organisationName ? <Text style={styles.organisation}>{organisationName}</Text> : null}
            <Text style={styles.eventName}>{eventName}</Text>
            <Text style={styles.eventMeta}>{eventMeta}</Text>
          </View>
          <View style={styles.summary}>
            <Text style={styles.title}>Check-in list</Text>
            <Text style={styles.summaryText}>
              {participantCountLabel(entries.length)}
              {checkedInCount > 0 ? `  ·  ${checkedInCount} already checked in` : ""}
            </Text>
          </View>
        </View>

        <ColumnHeaders fields={fields} />

        {entries.length === 0 ? (
          <Text style={styles.empty}>No participants to list.</Text>
        ) : (
          entries.map((entry) => <ParticipantRow key={entry.id} entry={entry} fields={fields} />)
        )}

        <View style={styles.footer} fixed>
          <Text>
            {eventName} · Generated {generatedAtLabel}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

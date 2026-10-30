import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { CheckInListEntry } from "@/features/printables/check-in-list";
import { chunk } from "@/lib/chunk";

const ROWS_PER_PAGE = 16;

const styles = StyleSheet.create({
  page: {
    padding: 28,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: "#111111",
  },
  header: {
    marginBottom: 8,
  },
  eventName: {
    fontSize: 15,
    fontWeight: 700,
    marginBottom: 2,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: 2,
  },
  title: {
    fontSize: 11,
    fontWeight: 600,
  },
  meta: {
    fontSize: 8,
    color: "#555555",
  },
  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    height: 22,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "#333333",
    backgroundColor: "#eeeeee",
    paddingVertical: 3,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    height: 27,
    borderBottomWidth: 0.5,
    borderColor: "#bbbbbb",
  },
  cell: {
    paddingHorizontal: 4,
    fontSize: 8,
    maxLines: 2,
    textOverflow: "ellipsis",
  },
  headerCell: {
    fontWeight: 700,
  },
  tick: {
    width: 24,
    alignItems: "center",
  },
  tickBox: {
    width: 9,
    height: 9,
    borderWidth: 1,
    borderColor: "#333333",
  },
  name: {
    width: 160,
  },
  email: {
    width: 210,
  },
  status: {
    width: 76,
  },
  field: {
    flexGrow: 1,
    flexBasis: 0,
  },
  empty: {
    paddingVertical: 18,
    textAlign: "center",
    color: "#555555",
  },
  footer: {
    position: "absolute",
    bottom: 14,
    left: 28,
    right: 28,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: "#777777",
  },
});

function ColumnHeaders({ fields }: { fields: readonly { id: string; label: string }[] }) {
  return (
    <View style={styles.tableHeader}>
      <View style={styles.tick} />
      <Text style={[styles.cell, styles.headerCell, styles.name]}>Name</Text>
      <Text style={[styles.cell, styles.headerCell, styles.email]}>Email</Text>
      <Text style={[styles.cell, styles.headerCell, styles.status]}>Check-in</Text>
      {fields.map((field) => (
        <Text key={field.id} style={[styles.cell, styles.headerCell, styles.field]} wrap={false}>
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
  fields: readonly { id: string; label: string }[];
}) {
  return (
    <View style={styles.row} wrap={false}>
      <View style={styles.tick}>
        <View style={styles.tickBox} />
      </View>
      <Text style={[styles.cell, styles.name]} wrap={false}>
        {entry.name}
      </Text>
      <Text style={[styles.cell, styles.email]} wrap={false}>
        {entry.email}
      </Text>
      <Text style={[styles.cell, styles.status]}>{entry.checkedIn ? "Checked in" : ""}</Text>
      {fields.map((field, index) => (
        <Text key={field.id} style={[styles.cell, styles.field]} wrap={false}>
          {entry.answers[index] ?? ""}
        </Text>
      ))}
    </View>
  );
}

export function CheckInListDocument({
  eventName,
  variantLabel,
  generatedAtLabel,
  fields,
  entries,
}: {
  eventName: string;
  variantLabel: string;
  generatedAtLabel: string;
  fields: readonly { id: string; label: string }[];
  entries: readonly CheckInListEntry[];
}) {
  const pages = chunk(entries, ROWS_PER_PAGE);

  const pageContents = (pages.length > 0 ? pages : [[]]).map((pageEntries, index) => ({
    entries: pageEntries,
    pageNumber: index + 1,
  }));

  return (
    <Document>
      {pageContents.map((page) => (
        <Page
          key={page.entries[0]?.id ?? "empty-check-in-list"}
          size="A4"
          orientation="landscape"
          style={styles.page}
        >
          <View style={styles.header}>
            <Text style={styles.eventName}>{eventName}</Text>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Check-in list</Text>
              <Text style={styles.meta}>{variantLabel}</Text>
            </View>
            <Text style={styles.meta}>
              {entries.length} {entries.length === 1 ? "participant" : "participants"} · Generated{" "}
              {generatedAtLabel}
            </Text>
          </View>

          <ColumnHeaders fields={fields} />

          {page.entries.length === 0 ? (
            <Text style={styles.empty}>No participants to list.</Text>
          ) : (
            page.entries.map((entry) => (
              <ParticipantRow key={entry.id} entry={entry} fields={fields} />
            ))
          )}

          <View style={styles.footer}>
            <Text>Check-in list</Text>
            <Text>
              Page {page.pageNumber} of {pageContents.length}
            </Text>
          </View>
        </Page>
      ))}
    </Document>
  );
}

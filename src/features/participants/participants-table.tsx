import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useConvex } from "convex/react";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type ColumnVisibilityState,
  useTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, PrinterIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { answerHasValue } from "@/shared/participant-answers";
import { BadgeReprintNote } from "@/features/printables/badge-reprint-note";
import { useBadgeReprint } from "@/features/printables/use-badge-reprint";
import { useOrg } from "@/lib/use-org";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { getColumnFilterValue } from "@/components/data-table/get-column-filter-value";
import {
  emailColumn,
  nameColumn,
  participantGlobalFilterFnFor,
  participantTableOptions,
} from "@/features/participants/participant-columns";
import { RowActionsCell } from "@/components/data-table/row-actions-cell";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useBulkSelection } from "@/components/data-table/use-bulk-selection";
import { useCsvExport } from "@/hooks/use-csv-export";
import { BulkDeleteParticipantsDialog } from "@/features/participants/bulk-delete-participants-dialog";
import { DeleteParticipantDialog } from "@/features/participants/delete-participant-dialog";
import { EditParticipantDialog } from "@/features/participants/edit-participant-dialog";
import { FieldValueCell } from "@/features/participants/field-value-cell";
import { ImportParticipantsDialog } from "@/features/participants/import-participants-dialog";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
  type CsvRegistration,
} from "@/features/participants/participant-csv";
import type {
  AnswerValue,
  ParticipantField,
  Registration,
} from "@/features/participants/participant-types";

function ActionsCell({
  reg,
  fields,
  onPrint,
  printing,
}: {
  reg: Registration;
  fields: ParticipantField[];
  onPrint: (reg: Registration) => void;
  printing: boolean;
}) {
  const editableFields = useMemo(
    () =>
      fields.filter(
        (field) =>
          field.archivedAt === undefined || answerHasValue(reg.fieldValues[field._id]?.value),
      ),
    [fields, reg.fieldValues],
  );

  return (
    <RowActionsCell
      extraActions={[
        {
          label: printing ? "Printing…" : "Print badge",
          icon: PrinterIcon,
          onClick: () => {
            if (!printing) onPrint(reg);
          },
        },
      ]}
      renderEdit={({ open, onOpenChange }) => (
        <EditParticipantDialog
          reg={reg}
          fields={editableFields}
          open={open}
          onOpenChange={onOpenChange}
        />
      )}
      renderDelete={({ open, onOpenChange }) => (
        <DeleteParticipantDialog reg={reg} open={open} onOpenChange={onOpenChange} />
      )}
    />
  );
}

function isAnswerValue(value: unknown): value is AnswerValue | undefined {
  return (
    value === undefined || value === null || typeof value === "string" || typeof value === "boolean"
  );
}

function buildFieldColumns(
  fields: ParticipantField[],
): ColumnDef<DataTableFeatures, Registration>[] {
  return fields.map((field) => ({
    id: `field_${field._id}`,
    meta: { label: field.label },
    header: field.label,
    accessorFn: (row: Registration) => row.fieldValues[field._id]?.value ?? null,
    cell: ({ getValue }) => {
      const value = getValue();

      return <FieldValueCell value={isAnswerValue(value) ? value : undefined} />;
    },
    enableSorting: false,
  }));
}

const checkInColumn: ColumnDef<DataTableFeatures, Registration> = {
  id: "checkIn",
  meta: { label: "Check-in" },
  accessorFn: (row: Registration) => Boolean(row.ticket?.checkedInAt),
  header: ({ column }) => <SortableHeader label="Check-in" column={column} />,
  cell: ({ row }) => {
    const checked = Boolean(row.getValue("checkIn"));

    return checked ? <Badge>Checked in</Badge> : <Text variant="muted">—</Text>;
  },
  filterFn: (row, _columnId, filterValue: string) => {
    if (filterValue === "all") return true;
    const checked = Boolean(row.original.ticket?.checkedInAt);

    return filterValue === "checked-in" ? checked : !checked;
  },
};

function badgeReprintColumn(
  timeZone: string | undefined,
): ColumnDef<DataTableFeatures, Registration> {
  return {
    id: "badgeReprint",
    meta: { label: "Badge reprint" },
    header: "Badge reprint",
    accessorFn: (row: Registration) => row.badgeReprint?.lastReprintedAt ?? null,
    cell: ({ row }) =>
      row.original.badgeReprint ? (
        <BadgeReprintNote summary={row.original.badgeReprint} timeZone={timeZone} />
      ) : (
        <Text variant="muted">—</Text>
      ),
    enableSorting: false,
  };
}

function buildActionsColumn(
  fields: ParticipantField[],
  onPrint: (reg: Registration) => void,
  printingRegistrationId: Id<"registrations"> | null,
): ColumnDef<DataTableFeatures, Registration> {
  return {
    id: "actions",
    meta: { className: "w-12" },
    enableHiding: false,
    enableSorting: false,
    cell: ({ row }) => (
      <ActionsCell
        reg={row.original}
        fields={fields}
        onPrint={onPrint}
        printing={printingRegistrationId === row.original._id}
      />
    ),
  };
}

const statusOptions = [
  { value: "all", label: "All" },
  { value: "checked-in", label: "Checked in" },
  { value: "not-checked-in", label: "Not checked in" },
] as const;

type StatusFilterValue = (typeof statusOptions)[number]["value"];

const statusLabels: Record<StatusFilterValue, string> = {
  all: "All",
  "checked-in": "Checked in",
  "not-checked-in": "Not checked in",
};

export function ParticipantsDataTable({
  eventId,
  registrations,
  fields,
}: {
  eventId: Id<"events">;
  registrations: Registration[];
  fields: ParticipantField[];
}) {
  const convex = useConvex();
  const { org } = useOrg();
  const { printBadge, printingRegistrationId } = useBadgeReprint(eventId);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const columns = useMemo(
    () => [
      selectionColumn<Registration>(),
      nameColumn<Registration>(),
      emailColumn<Registration>(),
      ...buildFieldColumns(fields),
      checkInColumn,
      badgeReprintColumn(org?.timeZone),
      buildActionsColumn(fields, (reg) => void printBadge(reg), printingRegistrationId),
    ],
    [fields, org?.timeZone, printBadge, printingRegistrationId],
  );

  const table = useTable({
    data: registrations,
    columns,
    state: {
      sorting,
      globalFilter,
      columnVisibility,
      columnFilters,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnFiltersChange: setColumnFilters,
    ...participantTableOptions,
    globalFilterFn: participantGlobalFilterFnFor<Registration>(),
    getRowId: (row) => row._id,
  });

  const { selectedIds, selectedCount, clearSelection, setSelectedIds } = useBulkSelection(table);

  const activeStatus = getColumnFilterValue(
    columnFilters,
    "checkIn",
    "all",
    statusOptions.map((option) => option.value),
  );

  const filteredCount = table.getFilteredRowModel().rows.length;

  const { exportingAll, exportedAllCount, exportingSelected, exportAll, exportSelected } =
    useCsvExport<CsvRegistration, Id<"registrations">>({
      fetchPage: (paginationOpts) =>
        convex.query(api.registrations.exportPage, { eventId, paginationOpts }),
      fetchSelected: (registrationIds) =>
        convex.query(api.registrations.exportByIds, { eventId, registrationIds }),
      buildCsv: (rows, options) => buildParticipantsCsv(rows, fields, options),
      filename: participantsCsvFilename(eventId),
      errorMessages: {
        all: "Could not export participants",
        selected: "Could not export selected participants",
      },
    });

  return (
    <DataTablePage
      count={registrations.length}
      filteredCount={filteredCount}
      noun="participant(s)"
      toolbar={
        <>
          <Input
            placeholder="Search by name or email…"
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            className="max-w-xs"
          />
          <ColumnRadioFilter
            menuLabel="Check-in status"
            value={activeStatus}
            options={statusOptions}
            labels={statusLabels}
            onChange={(value) =>
              table.getColumn("checkIn")?.setFilterValue(value === "all" ? undefined : value)
            }
          />
          <div className="ml-auto flex flex-wrap gap-2">
            <ImportParticipantsDialog eventId={eventId} fields={fields} />
            <CsvExportButton
              onClick={() => void exportAll()}
              exporting={exportingAll}
              count={exportedAllCount}
            />
            <ColumnVisibilityToggle table={table} />
          </div>
        </>
      }
      bulkBar={
        <BulkActionsBar selectedCount={selectedCount}>
          <Link
            to="/dashboard/events/$event/printables"
            params={{ event: eventId }}
            search={{ ids: selectedIds.join(",") }}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            <HugeiconsIcon icon={PrinterIcon} size={16} />
            Print badges
          </Link>
          <CsvExportButton
            onClick={() => void exportSelected(selectedIds)}
            exporting={exportingSelected}
          />
          <Button variant="destructive" size="sm" onClick={() => setBulkDeleteOpen(true)}>
            <HugeiconsIcon icon={Delete02Icon} size={16} />
            Delete
          </Button>
        </BulkActionsBar>
      }
      table={table}
      emptyState={
        <DataTableEmptyState
          isEmpty={registrations.length === 0}
          emptyTitle="No participants yet"
          emptyDescription="Participants will appear here once they register."
          noMatchTitle="No matching participants"
          noMatchDescription="Try adjusting your search or filters."
        />
      }
    >
      <BulkDeleteParticipantsDialog
        registrationIds={selectedIds}
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDeleted={clearSelection}
        onPartial={setSelectedIds}
      />
    </DataTablePage>
  );
}

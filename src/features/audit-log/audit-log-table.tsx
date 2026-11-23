import { useCallback, useMemo, useState } from "react";
import { useConvex, useMutation, usePaginatedQuery } from "convex/react";
import type { PaginationResult } from "convex/server";
import { convexQuery } from "@convex-dev/react-query";
import {
  functionalUpdate,
  useTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ChevronDownIcon, ChevronRightIcon, HistoryIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { DateTimeCell } from "@/components/data-table/date-time-cell";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { EntityAvatar } from "@/components/entity-avatar";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { dataTableFeatures, type DataTableFeatures } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCsvExport } from "@/hooks/use-csv-export";
import { EMPTY_TABLE_ROWS, useTablePage } from "@/hooks/use-table-page";
import { buildCsvTable } from "@/lib/csv";
import { formatDateTimeMinute } from "@/lib/format";
import { membershipRoleLabel } from "@/shared/permissions";
import { AuditLogFilters } from "@/features/audit-log/audit-log-filters";
import { useAuditLogFilters } from "@/features/audit-log/use-audit-log-filters";

type Entry = Doc<"auditLog">;

function changeValue(field: string, value: string | undefined) {
  if (field === "Check-in") {
    if (value === "checked-in") return "Checked in";

    if (value === "not-checked-in") return "Not checked in";
  }

  if (field === "Role" && (value === "admin" || value === "helper")) {
    return membershipRoleLabel(value);
  }

  return value ?? "None";
}

function AuditTargets({ targets }: { targets: Entry["targets"] }) {
  return (
    <>
      {targets.map((target) => (
        <div key={target.id} className="min-w-0 border-t pt-3 first:border-t-0 first:pt-0">
          <p className="break-words text-sm font-medium">{target.label}</p>
          <Text variant="caption" className="break-all font-mono">
            {target.id}
          </Text>
          {target.changes.length > 0 ? (
            <dl className="mt-3 divide-y text-sm">
              {target.changes.map((change) => (
                <div key={change.field} className="grid gap-1 py-2 sm:grid-cols-[1fr_2fr]">
                  <dt className="font-medium">{change.field}</dt>
                  <dd className="break-words text-muted-foreground">
                    {change.before === undefined && change.after === undefined
                      ? "Changed"
                      : `${changeValue(change.field, change.before)} → ${changeValue(change.field, change.after)}`}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ))}
    </>
  );
}

function BulkAuditTargets({ entryId }: { entryId: Entry["_id"] }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.auditLog.listTargets,
    { entryId },
    { initialNumItems: 25 },
  );

  return (
    <>
      <AuditTargets targets={results} />
      {status === "CanLoadMore" ? (
        <Button variant="outline" onClick={() => loadMore(25)}>
          Load more records
        </Button>
      ) : null}
      {status === "LoadingFirstPage" || status === "LoadingMore" ? (
        <Skeleton className="h-20 w-full" />
      ) : null}
    </>
  );
}

function AuditDetails({ entry }: { entry: Entry }) {
  return (
    <Stack gap={3} className="px-4 py-4" id={`audit-details-${entry._id}`}>
      {entry.batchId ? (
        <BulkAuditTargets entryId={entry._id} />
      ) : (
        <AuditTargets targets={entry.targets} />
      )}
    </Stack>
  );
}

function auditTargetLabel(entry: Entry) {
  if (entry.batchId) return "Bulk action";

  if (entry.targets.length > 1) return `${entry.targets.length} records`;

  return entry.targets[0]?.label;
}

function auditColumns(
  timeZone: string,
  searching: boolean,
  expandedId: Entry["_id"] | null,
  toggleDetails: (id: Entry["_id"]) => void,
): ColumnDef<DataTableFeatures, Entry>[] {
  return [
    {
      id: "time",
      meta: { label: "Time" },
      accessorKey: "_creationTime",
      header: ({ column }) => (
        <SortableHeader
          label="Time"
          column={column}
          disabledReason={searching ? "Search results are ordered by relevance" : undefined}
        />
      ),
      cell: ({ row }) => <DateTimeCell value={row.original._creationTime} timeZone={timeZone} />,
    },
    {
      id: "actor",
      meta: { label: "Person" },
      header: "Person",
      cell: ({ row }) => (
        <Row gap={2}>
          <EntityAvatar
            size={28}
            seed={row.original.actorId}
            name={row.original.actorName}
            src={row.original.actorAvatarUrl}
          />
          <Stack gap={0} className="min-w-0">
            <span className="font-medium">{row.original.actorName}</span>
            <Text variant="caption" as="span">
              {membershipRoleLabel(row.original.actorRole)}
            </Text>
          </Stack>
        </Row>
      ),
    },
    {
      id: "action",
      header: "Action",
      meta: { label: "Action" },
      enableHiding: false,
      cell: ({ row }) => (
        <Stack gap={0}>
          <span className="font-medium">{row.original.action}</span>
          <Text variant="caption" as="span">
            {auditTargetLabel(row.original)}
          </Text>
        </Stack>
      ),
    },
    {
      id: "event",
      header: "Event",
      meta: { label: "Event" },
      cell: ({ row }) => row.original.eventName ?? "—",
    },
    {
      id: "details",
      meta: { className: "w-12" },
      enableHiding: false,
      cell: ({ row }) => {
        const entry = row.original;

        if (!entry.batchId && entry.targets.length === 0) return null;

        const expanded = entry._id === expandedId;

        return (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${expanded ? "Hide" : "Show"} details for ${entry.action.toLowerCase()}`}
            aria-expanded={expanded}
            aria-controls={expanded ? `audit-details-${entry._id}` : undefined}
            onClick={() => toggleDetails(entry._id)}
          >
            {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
            Details
          </Button>
        );
      },
    },
  ];
}

export function AuditLogTable({ timeZone }: { timeZone: string }) {
  const convex = useConvex();
  const recordExport = useMutation(api.auditLog.recordAuditExport);
  const filters = useAuditLogFilters(timeZone);
  const { criteria, order, setOrder, search } = filters;
  const [expandedId, setExpandedId] = useState<Entry["_id"] | null>(null);

  const toggleDetails = useCallback((id: Entry["_id"]) => {
    setExpandedId((current) => (current === id ? null : id));
  }, []);

  const pages = useTablePage({
    resetKey: JSON.stringify(criteria),
    keepEmptyPages: true,
    query: (paginationOpts) =>
      convexQuery(api.auditLog.listPage, { filters: criteria, paginationOpts }),
  });

  const columns = useMemo(
    () => auditColumns(timeZone, search.searching, expandedId, toggleDetails),
    [timeZone, search.searching, expandedId, toggleDetails],
  );

  const sorting: SortingState = criteria.term ? [] : [{ id: "time", desc: order === "desc" }];

  const table = useTable({
    features: dataTableFeatures,
    data: pages.rows ?? EMPTY_TABLE_ROWS,
    columns,
    state: { sorting },
    manualSorting: true,
    onSortingChange: (updater) => {
      const [next] = functionalUpdate(updater, sorting);

      if (next) setOrder(next.desc ? "desc" : "asc");
    },
    getRowId: (row) => row._id,
  });

  const { exportingAll, exportedAllCount, exportAll } = useCsvExport<Entry, Entry["_id"]>({
    fetchPage: async (paginationOpts) => {
      const result = await convex.query(api.auditLog.listPage, {
        filters: criteria,
        paginationOpts,
      });

      const page = [];

      for (const entry of result.page) {
        if (!entry.batchId) {
          page.push(entry);

          continue;
        }

        const targets: Entry["targets"] = [];
        let cursor: string | null = null;
        let isDone = false;

        while (!isDone) {
          const batch: PaginationResult<Entry["targets"][number]> = await convex.query(
            api.auditLog.listTargets,
            { entryId: entry._id, paginationOpts: { numItems: 100, cursor } },
          );

          targets.push(...batch.page);
          cursor = batch.continueCursor;
          isDone = batch.isDone;
        }

        page.push({ ...entry, targets });
      }

      return { ...result, page };
    },
    buildCsv: (rows, options) =>
      buildCsvTable(
        ["Time", "Person", "Role", "Action", "Event", "Affected records"],
        rows.map((row) => [
          formatDateTimeMinute(row._creationTime, timeZone),
          row.actorName,
          membershipRoleLabel(row.actorRole),
          row.action,
          row.eventName ?? "",
          JSON.stringify(row.targets),
        ]),
        options,
      ),
    beforeDownload: async () => {
      await recordExport({});
    },
    filename: "audit-log.csv",
    errorMessages: {
      all: "Could not export audit log",
      selected: "Could not export selected entries",
    },
  });

  const expandedEntry = pages.rows?.find(({ _id }) => _id === expandedId);

  return (
    <DataTablePage
      toolbar={
        <>
          <Input
            size="sm"
            aria-label="Search audit log"
            placeholder="Search actions or records…"
            value={search.typedTerm}
            onChange={(e) => search.onInputChange(e.target.value)}
            className="w-full sm:max-w-56"
          />
          <AuditLogFilters state={filters} />
          <Row gap={2} className="ml-auto">
            <CsvExportButton
              exporting={exportingAll}
              count={exportedAllCount}
              onClick={() => void exportAll()}
            />
            <ColumnVisibilityToggle table={table} />
          </Row>
        </>
      }
      table={table}
      expandedRow={
        expandedEntry
          ? { id: expandedEntry._id, content: <AuditDetails entry={expandedEntry} /> }
          : undefined
      }
      emptyState={
        pages.rows === undefined ? (
          <Skeleton className="mx-auto h-24 w-full" />
        ) : (
          <DataTableEmptyState
            icon={HistoryIcon}
            isEmpty={!filters.hasFilters && !criteria.term && pages.pageNumber === 1}
            emptyTitle="No audit entries yet"
            emptyDescription="Actions by admins and helpers will appear here."
            noMatchTitle={pages.canNext ? "No matches on this page" : "No matching entries"}
            noMatchDescription={
              pages.canNext
                ? "Go to the next page to keep looking."
                : "Try adjusting the search or filters."
            }
          />
        )
      }
      footer={
        <DataTablePagination
          pageNumber={pages.pageNumber}
          pageCount={null}
          canPrevious={pages.canPrevious}
          canNext={pages.canNext}
          onPrevious={pages.previous}
          onNext={pages.next}
        />
      }
    />
  );
}

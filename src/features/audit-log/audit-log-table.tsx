import { createContext, use, useMemo, useRef, useState } from "react";
import { useConvex, usePaginatedQuery } from "convex/react";
import type { PaginationResult } from "convex/server";
import { functionalUpdate, useTable } from "@tanstack/react-table";
import type { CellContext, ColumnDef, SortingState } from "@tanstack/react-table";
import { ChevronRightIcon, HistoryIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DataTableFooter } from "@/components/data-table/data-table-footer";
import { DateTimeCell } from "@/components/data-table/date-time-cell";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { EntityAvatar } from "@/components/entity-avatar";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { dataTableFeatures } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { useCsvExport } from "@/hooks/use-csv-export";
import { EMPTY_TABLE_ROWS, useTablePage } from "@/hooks/use-table-page";
import { buildCsvTable, csvDateTimeHeader } from "@/lib/csv";
import { formatDateTimeMinute } from "@/lib/format";
import { eventDateToInput, eventTimeToInput } from "@/shared/event-schedule";
import { cn } from "@/lib/utils";
import { membershipRoleLabel } from "@/shared/permissions";
import { auditLogListQuery } from "@/features/events/event-table-queries";
import {
  auditActionCaption,
  auditEntryEventName,
  auditViaLabel,
} from "@/features/audit-log/audit-log-display";
import { AuditLogFilters } from "@/features/audit-log/audit-log-filters";
import { useAuditLogFilters } from "@/features/audit-log/use-audit-log-filters";

type Entry = Doc<"auditLog">;

type AuditActivation = "pointer" | "instant";

type AuditDisclosure = { expandedId: Entry["_id"] | null; activation: AuditActivation };

const AuditDisclosureContext = createContext<{
  disclosure: AuditDisclosure;
  toggleDetails: (id: Entry["_id"], activation: AuditActivation) => void;
} | null>(null);

const auditClockFields = new Set(["Start time", "End time"]);
const auditCalendarFields = new Set(["Start date", "End date"]);

const auditTimestampFields = new Set([
  "Deletion requested",
  "Valid from",
  "Valid until",
  "Archived",
  "Scheduled for",
]);

function changeValue(field: string, value: string | undefined, timeZone: string) {
  if (value === undefined) return "None";

  if (auditClockFields.has(field)) return eventTimeToInput(Number(value));

  if (auditCalendarFields.has(field)) return eventDateToInput(Number(value));

  if (auditTimestampFields.has(field)) return formatDateTimeMinute(Number(value), timeZone);

  if (field === "Check-in" || field.startsWith("Check-in: ")) {
    if (value === "checked-in") return "Checked in";

    if (value === "not-checked-in") return "Not checked in";
  }

  if (field === "Role" && (value === "admin" || value === "helper")) {
    return membershipRoleLabel(value);
  }

  return value;
}

function changeSummary(change: Entry["targets"][number]["changes"][number], timeZone: string) {
  if (change.before === undefined && change.after === undefined) return "Changed";

  return `${changeValue(change.field, change.before, timeZone)} → ${changeValue(change.field, change.after, timeZone)}`;
}

function AuditTargets({
  targets,
  timeZone,
}: {
  targets: { key: string; target: Entry["targets"][number] }[];
  timeZone: string;
}) {
  return (
    <>
      {targets.map(({ key, target }) => (
        <div key={key} className="min-w-0 border-t pt-3 first:border-t-0 first:pt-0">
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
                    {changeSummary(change, timeZone)}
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

function BulkAuditTargets({ entryId, timeZone }: { entryId: Entry["_id"]; timeZone: string }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.auditLog.listTargets,
    { entryId },
    { initialNumItems: 25 },
  );

  return (
    <>
      <AuditTargets
        targets={results.map(({ _id, target }) => ({ key: _id, target }))}
        timeZone={timeZone}
      />
      {status === "CanLoadMore" ? (
        <Button variant="outline" onClick={() => loadMore(25)}>
          Load more records
        </Button>
      ) : null}
      {status === "LoadingFirstPage" || status === "LoadingMore" ? (
        <Skeleton className="delayed-reveal h-20 w-full" />
      ) : null}
    </>
  );
}

function AuditDetails({ entry, timeZone }: { entry: Entry; timeZone: string }) {
  const eventName = auditEntryEventName(entry);

  return (
    <Stack gap={3} className="px-4 py-4" id={`audit-details-${entry._id}`}>
      {eventName ? (
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">Event</span>
          <Text variant="muted" as="span">
            {eventName}
          </Text>
        </div>
      ) : null}
      {entry.paginatedTargets ? (
        <BulkAuditTargets entryId={entry._id} timeZone={timeZone} />
      ) : (
        <AuditTargets
          targets={entry.targets.map((target) => ({ key: target.id, target }))}
          timeZone={timeZone}
        />
      )}
    </Stack>
  );
}

function AuditDetailsCell({ row }: CellContext<DataTableFeatures, Entry>) {
  const context = use(AuditDisclosureContext);
  const chevron = useRef<SVGSVGElement>(null);
  const opacitySettle = useRef<Animation>(null);
  const entry = row.original;
  const expanded = entry._id === context?.disclosure.expandedId;

  const [chevronState, setChevronState] = useState<{
    expanded: boolean;
    activation: AuditActivation;
  }>({
    expanded,
    activation: "instant",
  });

  if (!context || (!entry.paginatedTargets && entry.targets.length === 0)) return null;

  const { disclosure, toggleDetails } = context;

  if (expanded !== chevronState.expanded) {
    setChevronState({ expanded, activation: disclosure.activation });
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={`${expanded ? "Hide" : "Show"} details for ${entry.action.toLowerCase()}`}
      aria-expanded={expanded}
      aria-controls={expanded ? `audit-details-${entry._id}` : undefined}
      onClick={(event) => {
        const pointer = event.detail > 0;

        toggleDetails(entry._id, pointer ? "pointer" : "instant");
        opacitySettle.current?.cancel();

        if (pointer && matchMedia("(prefers-reduced-motion: reduce)").matches) {
          opacitySettle.current =
            chevron.current?.animate([{ opacity: 0.8 }, { opacity: 1 }], 80) ?? null;
        }
      }}
    >
      <ChevronRightIcon
        ref={chevron}
        aria-hidden="true"
        className={cn(
          "origin-center opacity-80 in-aria-expanded:rotate-90 motion-reduce:opacity-100",
          chevronState.activation === "pointer" &&
            "motion-safe:transition-[rotate] motion-safe:duration-120 motion-safe:ease-out",
        )}
      />
      Details
    </Button>
  );
}

function auditColumns(timeZone: string, searching: boolean): ColumnDef<DataTableFeatures, Entry>[] {
  return [
    {
      id: "time",
      meta: { label: "Time", loadingClassName: "w-32" },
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
      meta: { label: "Person", loadingClassName: "w-36" },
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
            <Row gap={1} className="flex-wrap">
              <Text variant="caption" as="span">
                {membershipRoleLabel(row.original.actorRole)}
              </Text>
              {row.original.via ? (
                <Badge variant="info" size="sm">
                  {auditViaLabel(row.original.via)}
                </Badge>
              ) : null}
            </Row>
          </Stack>
        </Row>
      ),
    },
    {
      id: "action",
      header: "Action",
      meta: { label: "Action", loadingClassName: "w-44" },
      enableHiding: false,
      cell: ({ row }) => {
        const caption = auditActionCaption(row.original);

        return (
          <Stack gap={0}>
            <span className="font-medium">{row.original.action}</span>
            {caption ? (
              <Text variant="caption" as="span">
                {caption}
              </Text>
            ) : null}
          </Stack>
        );
      },
    },
    {
      id: "details",
      meta: { className: "w-12" },
      enableHiding: false,
      cell: AuditDetailsCell,
    },
  ];
}

/** Renders the paginated Audit log table with search, filters, CSV export and expandable entry details in the given time zone. */
export function AuditLogTable({ timeZone }: { timeZone: string }) {
  const convex = useConvex();
  const filters = useAuditLogFilters(timeZone);
  const { criteria, order, setOrder, search } = filters;

  const [disclosure, setDisclosure] = useState<AuditDisclosure>({
    expandedId: null,
    activation: "instant",
  });

  const disclosureContext = useMemo(
    () => ({
      disclosure,
      toggleDetails: (id: Entry["_id"], activation: AuditActivation) => {
        setDisclosure((current) => ({
          expandedId: current.expandedId === id ? null : id,
          activation,
        }));
      },
    }),
    [disclosure],
  );

  const pages = useTablePage({
    resetKey: JSON.stringify(criteria),
    keepEmptyPages: true,
    query: (paginationOpts) => auditLogListQuery(criteria, paginationOpts),
  });

  const relevanceSearch =
    search.searching && criteria.from === undefined && criteria.until === undefined;

  const columns = useMemo(
    () => auditColumns(timeZone, relevanceSearch),
    [timeZone, relevanceSearch],
  );

  const sorting: SortingState = relevanceSearch ? [] : [{ id: "time", desc: order === "desc" }];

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
        if (!entry.paginatedTargets) {
          page.push(entry);

          continue;
        }

        const targets: Entry["targets"] = [];
        let cursor: string | null = null;
        let isDone = false;

        while (!isDone) {
          const batch: PaginationResult<Doc<"auditLogTargets">> = await convex.query(
            api.auditLog.listTargets,
            {
              entryId: entry._id,
              paginationOpts: { numItems: 500, cursor },
            },
          );

          targets.push(...batch.page.map(({ target }) => target));
          cursor = batch.continueCursor;
          isDone = batch.isDone;
        }

        page.push({ ...entry, targets });
      }

      return { ...result, page };
    },
    buildCsv: (rows, options) =>
      buildCsvTable(
        [
          csvDateTimeHeader("Time", timeZone),
          "Entry ID",
          "Person",
          "Role",
          "Via",
          "Action",
          "Event",
          "Record ID",
          "Record",
          "Changes",
        ],
        rows.flatMap((row) => {
          const entry = [
            formatDateTimeMinute(row._creationTime, timeZone),
            row._id,
            row.actorName,
            membershipRoleLabel(row.actorRole),
            row.via ? auditViaLabel(row.via) : "",
            row.action,
            row.eventName ?? "",
          ];

          if (row.targets.length === 0) return [[...entry, "", "", ""]];

          return row.targets.map((target) => [
            ...entry,
            target.id,
            target.label,
            target.changes
              .map((change) => `${change.field}: ${changeSummary(change, timeZone)}`)
              .join("\n"),
          ]);
        }),
        options,
      ),
    filename: "audit-log.csv",
    errorMessages: {
      all: "Could not export audit log",
      selected: "Could not export selected entries",
    },
  });

  const expandedEntry = pages.rows?.find(({ _id }) => _id === disclosure.expandedId);

  const tablePage = (
    <DataTablePage
      loadingRows={pages.rows === undefined ? 6 : undefined}
      loadingRowClassName="h-[3.5rem]"
      toolbar={{
        search: {
          label: "Search audit log",
          placeholder: "Search audit log…",
          value: search.typedTerm,
          onChange: search.onInputChange,
        },
        filters: <AuditLogFilters state={filters} />,
        exportAction: {
          exporting: exportingAll,
          disabled: search.typedTerm.trim() !== (criteria.term ?? ""),
          count: exportedAllCount,
          onClick: () => void exportAll(),
        },
      }}
      table={table}
      expandedRow={
        expandedEntry
          ? {
              id: expandedEntry._id,
              content: <AuditDetails entry={expandedEntry} timeZone={timeZone} />,
            }
          : undefined
      }
      emptyState={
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
      }
      footer={
        <DataTableFooter
          count={
            pages.rows && {
              rowsShown: pages.rows.length,
              rowsTotal: null,
              noun: { singular: "entry", plural: "entries" },
            }
          }
          page={{
            pageNumber: pages.pageNumber,
            pageCount: null,
            canPrevious: pages.canPrevious,
            canNext: pages.canNext,
            onPrevious: pages.previous,
            onNext: pages.next,
          }}
        />
      }
    />
  );

  return <AuditDisclosureContext value={disclosureContext}>{tablePage}</AuditDisclosureContext>;
}

import { useMemo } from "react";
import { useConvex } from "convex/react";
import { convexQuery } from "@convex-dev/react-query";
import {
  type ColumnDef,
  type SortingState,
  type Updater,
  functionalUpdate,
  useTable,
} from "@tanstack/react-table";
import { ExternalLinkIcon, ReceiptIcon } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { dataTableFeatures, type DataTableFeatures } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Stack } from "@/components/layout";
import { RowActionsMenu } from "@/components/row-actions-menu";
import { Text } from "@/components/text";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { DateTimeCell } from "@/components/data-table/date-time-cell";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useCrossPageSelection } from "@/components/data-table/use-cross-page-selection";
import { useCsvExport } from "@/hooks/use-csv-export";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import { EMPTY_TABLE_ROWS, useTablePage } from "@/hooks/use-table-page";
import { ParticipantsTableSkeleton } from "@/features/participants/participants-table-skeleton";
import {
  buildPaymentsCsv,
  paymentsCsvFilename,
  type CsvPayment,
} from "@/features/payments/payment-csv";
import { PaymentDisputeBadge, PaymentStatusBadge } from "@/features/payments/payment-status-badge";
import type { PaymentsSearch } from "@/features/payments/payments-search";
import { formatPrice } from "@/shared/money";
import { paymentFilterLabels, paymentFilterSchema, type PaymentFilter } from "@/shared/payments";

type Payment = FunctionReturnType<typeof api.payments.listPage>["page"][number];

type FilterValue = PaymentFilter | "all";

const filterOptions = [
  { value: "all", label: "All" },
  ...paymentFilterSchema.options.map((value) => ({ value, label: paymentFilterLabels[value] })),
] satisfies { value: FilterValue; label: string }[];

const filterLabels: Record<FilterValue, string> = { all: "All", ...paymentFilterLabels };

const SEARCH_SORT_REASON = "Search results are in order of relevance";

function buildColumns(
  timeZone: string,
  searching: boolean,
): ColumnDef<DataTableFeatures, Payment>[] {
  return [
    selectionColumn<Payment>(),
    {
      id: "participant",
      meta: { label: "Participant" },
      header: "Participant",
      enableSorting: false,
      cell: ({ row }) => (
        <Stack gap={1} className="min-w-0">
          <span className="font-medium">{row.original.attendeeName}</span>
          <Text variant="caption" as="span">
            {row.original.attendeeEmail}
          </Text>
        </Stack>
      ),
    },
    {
      id: "status",
      meta: { label: "Status" },
      header: "Status",
      enableSorting: false,
      cell: ({ row }) =>
        row.original.disputeStatus ? (
          <PaymentDisputeBadge status={row.original.disputeStatus} />
        ) : (
          <PaymentStatusBadge state={row.original.state} />
        ),
    },
    {
      id: "started",
      meta: { label: "Started" },
      accessorFn: (row) => row._creationTime,
      header: ({ column }) => (
        <SortableHeader
          label="Started"
          column={column}
          disabledReason={searching ? SEARCH_SORT_REASON : undefined}
        />
      ),
      cell: ({ row }) => <DateTimeCell value={row.original._creationTime} timeZone={timeZone} />,
    },
    {
      id: "amount",
      meta: { label: "Amount", className: "text-right" },
      header: () => <div className="text-right">Amount</div>,
      enableSorting: false,
      cell: ({ row }) => {
        const { amountCents, discount } = row.original;

        return (
          <Stack gap={1} className="items-end tabular-nums">
            <span>{formatPrice(amountCents)}</span>
            {discount ? (
              <Text variant="caption" as="span">
                {discount.code} −{formatPrice(discount.amountCents)}
              </Text>
            ) : null}
          </Stack>
        );
      },
    },
    {
      id: "actions",
      meta: { className: "w-12" },
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) => {
        const { stripeUrl } = row.original;

        if (!stripeUrl) return null;

        return (
          <div className="flex justify-end">
            <RowActionsMenu
              actions={[
                {
                  label: "Open in Stripe",
                  icon: ExternalLinkIcon,
                  onClick: () => window.open(stripeUrl, "_blank", "noopener,noreferrer"),
                },
              ]}
            />
          </div>
        );
      },
    },
  ];
}

export function PaymentsDataTable({
  event,
  search,
  onSearchChange,
}: {
  event: Doc<"events">;
  search: PaymentsSearch;
  onSearchChange: (next: PaymentsSearch) => void;
}) {
  const eventId = event._id;
  const convex = useConvex();
  const timeZone = useOrgTimeZone();
  const selection = useCrossPageSelection<"checkoutSessions">();

  const { typedTerm, searching, onInputChange } = useSearchTermInput(search.q, (q) =>
    onSearchChange({ q }),
  );

  const order = search.order ?? "desc";
  const term = search.q?.trim() ?? "";
  const filter = term ? undefined : search.filter;

  const pages = useTablePage({
    resetKey: JSON.stringify([order, filter, term]),
    query: (paginationOpts) =>
      term
        ? convexQuery(api.payments.searchPage, { eventId, term, paginationOpts })
        : convexQuery(api.payments.listPage, { eventId, filter, order, paginationOpts }),
  });

  const columns = useMemo(() => buildColumns(timeZone, searching), [timeZone, searching]);
  const sorting: SortingState = term ? [] : [{ id: "started", desc: order === "desc" }];

  function changeSorting(updater: Updater<SortingState>) {
    const [next] = functionalUpdate(updater, sorting);

    if (next?.id === "started") onSearchChange({ order: next.desc ? "desc" : "asc" });
  }

  const table = useTable({
    features: dataTableFeatures,
    data: pages.rows ?? EMPTY_TABLE_ROWS,
    columns,
    state: { sorting, rowSelection: selection.rowSelection },
    manualSorting: true,
    manualFiltering: true,
    enableRowSelection: true,
    onSortingChange: changeSorting,
    onRowSelectionChange: selection.onRowSelectionChange,
    getRowId: (row) => row._id,
  });

  const { exportingAll, exportedAllCount, exportingSelected, exportAll, exportSelected } =
    useCsvExport<CsvPayment, Id<"checkoutSessions">>({
      beforeDownload: async () => {
        await convex.mutation(api.auditLog.recordEventExport, { eventId, data: "Payments" });
      },
      fetchPage: (paginationOpts) =>
        convex.query(api.payments.exportPage, { eventId, filter, paginationOpts }),
      fetchSelected: (checkoutIds) =>
        convex.query(api.payments.exportByIds, { eventId, checkoutIds }),
      buildCsv: (rows, options) => buildPaymentsCsv(rows, timeZone, options),
      filename: paymentsCsvFilename(event.slug),
      errorMessages: {
        all: "Could not export payments",
        selected: "Could not export selected payments",
      },
    });

  if (pages.rows === undefined) return <ParticipantsTableSkeleton />;

  const isEmpty = !term && !filter && pages.pageNumber === 1 && pages.rows.length === 0;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Payments</Text>
        <Text variant="muted">Track checkouts, refunds, and disputes.</Text>
      </Stack>
      <DataTablePage
        toolbar={
          <>
            <Input
              size="sm"
              placeholder="Search by name or email…"
              value={typedTerm}
              onChange={(e) => onInputChange(e.target.value)}
              className="max-w-xs"
            />
            <ColumnRadioFilter
              menuLabel="Status"
              value={searching ? "all" : (search.filter ?? "all")}
              options={filterOptions}
              labels={filterLabels}
              disabled={searching}
              onChange={(value) => onSearchChange({ filter: value === "all" ? undefined : value })}
            />
            <div className="ml-auto">
              <CsvExportButton
                onClick={() => void exportAll()}
                exporting={exportingAll}
                disabled={exportingSelected}
                count={exportedAllCount}
              />
            </div>
          </>
        }
        bulkBar={
          <BulkActionsBar
            selectedCount={selection.selectedCount}
            onExportSelected={() => void exportSelected(selection.selectedIds)}
            exportingSelected={exportingSelected}
            exportDisabled={exportingAll}
          />
        }
        table={table}
        emptyState={
          <DataTableEmptyState
            icon={ReceiptIcon}
            isEmpty={isEmpty}
            emptyTitle="No payments yet"
            emptyDescription="Payments appear here once someone starts checking out."
            noMatchTitle="No matching payments"
            noMatchDescription="Try adjusting your search or filters."
          />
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
    </Stack>
  );
}

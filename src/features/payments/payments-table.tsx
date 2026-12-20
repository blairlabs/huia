import { useCallback, useMemo, useState } from "react";
import { Result } from "effect";
import { useConvex } from "convex/react";
import { convexQuery } from "@convex-dev/react-query";
import { functionalUpdate, useTable } from "@tanstack/react-table";
import type {
  ColumnDef,
  ColumnVisibilityState,
  SortingState,
  Updater,
} from "@tanstack/react-table";
import { ArrowUpRightIcon, ReceiptIcon } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { dataTableFeatures } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Stack } from "@/components/layout";
import { RowActionsMenu } from "@/components/row-actions-menu";
import { Text } from "@/components/text";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { CopyTextButton } from "@/components/copy-text-button";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DataTableFooter } from "@/components/data-table/data-table-footer";
import { DateTimeCell } from "@/components/data-table/date-time-cell";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useCrossPageSelection } from "@/components/data-table/use-cross-page-selection";
import { useCsvExport } from "@/hooks/use-csv-export";
import { openUrlInClickTab } from "@/lib/open-click-tab";
import { showOpenClickTabFailure } from "@/lib/open-click-tab-feedback";
import { toastError } from "@/lib/toast";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import { EMPTY_TABLE_ROWS, useTablePage } from "@/hooks/use-table-page";
import { paymentsListQuery } from "@/features/events/event-table-queries";
import { buildPaymentsCsv, paymentsCsvFilename } from "@/features/payments/payment-csv";
import type { CsvPayment } from "@/features/payments/payment-csv";
import { PaymentDisputeBadge, PaymentStatusBadge } from "@/features/payments/payment-status-badge";
import type { PaymentsSearch } from "@/features/payments/payments-search";
import { formatPrice } from "@/shared/money";
import { paymentFilterLabels, paymentFilterSchema } from "@/shared/payments";
import type { PaymentFilter } from "@/shared/payments";

type Payment = FunctionReturnType<typeof api.payments.listPage>["page"][number];

type OpenReceipt = (checkoutId: Id<"checkoutSessions">) => Promise<void>;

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
  openReceipt: OpenReceipt,
): ColumnDef<DataTableFeatures, Payment>[] {
  return [
    selectionColumn<Payment>(),
    {
      id: "participant",
      meta: { label: "Participant", loadingClassName: "w-48" },
      header: "Participant",
      enableSorting: false,
      cell: ({ row }) => (
        <Stack gap={1} className="min-w-0">
          <span className="font-medium">{row.original.attendeeName}</span>
          <CopyTextButton
            masked
            subject="email address"
            value={row.original.attendeeEmail}
            className="text-xs sm:text-xs"
          />
        </Stack>
      ),
    },
    {
      id: "status",
      meta: { label: "Status", loadingClassName: "w-20" },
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
      meta: { label: "Started", loadingClassName: "w-36" },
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
      meta: { label: "Amount", className: "text-right", loadingClassName: "ml-auto w-16" },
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
                  icon: ArrowUpRightIcon,
                  onClick: () => window.open(stripeUrl, "_blank", "noopener,noreferrer"),
                },
                ...(row.original.stripePaymentIntentId
                  ? [
                      {
                        label: "Open receipt",
                        icon: ReceiptIcon,
                        onClick: () => void openReceipt(row.original._id),
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        );
      },
    },
  ];
}

/** Renders an Event's Payments table with search, status filter, sorting, receipt actions and CSV export of all or selected Checkouts. */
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
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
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
        : paymentsListQuery(eventId, paginationOpts, { filter, order }),
  });

  const openReceipt = useCallback<OpenReceipt>(
    async (checkoutId) => {
      try {
        const opened = await openUrlInClickTab(
          async () =>
            await convex.action(api.checkouts.receipts.receiptUrlForPayment, { checkoutId }),
        );

        if (Result.isFailure(opened)) {
          showOpenClickTabFailure(opened.failure, {
            unavailable:
              "Stripe has no receipt for this payment. Use Open in Stripe to view the payment in Stripe.",
            fallback: "Could not open the payment receipt",
          });
        }
      } catch (cause) {
        toastError(cause, "Could not open the payment receipt");
      }
    },
    [convex],
  );

  const columns = useMemo(
    () => buildColumns(timeZone, searching, openReceipt),
    [timeZone, searching, openReceipt],
  );

  const sorting: SortingState = term ? [] : [{ id: "started", desc: order === "desc" }];

  function changeSorting(updater: Updater<SortingState>) {
    const [next] = functionalUpdate(updater, sorting);

    if (next?.id === "started") onSearchChange({ order: next.desc ? "desc" : "asc" });
  }

  const table = useTable({
    features: dataTableFeatures,
    data: pages.rows ?? EMPTY_TABLE_ROWS,
    columns,
    state: { sorting, columnVisibility, rowSelection: selection.rowSelection },
    manualSorting: true,
    manualFiltering: true,
    enableRowSelection: true,
    onSortingChange: changeSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: selection.onRowSelectionChange,
    getRowId: (row) => row._id,
  });

  const { exportingAll, exportedAllCount, exportingSelected, exportAll, exportSelected } =
    useCsvExport<CsvPayment, Id<"checkoutSessions">>({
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

  const isEmpty = !term && !filter && pages.pageNumber === 1 && pages.rows?.length === 0;

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Payments</Text>
        <Text variant="muted">Track checkouts, refunds, and disputes.</Text>
      </Stack>
      <DataTablePage
        loadingRows={pages.rows === undefined ? 5 : undefined}
        loadingRowClassName="h-[3.5rem]"
        toolbar={{
          search: { label: "Search payments", value: typedTerm, onChange: onInputChange },
          filters: (
            <ColumnRadioFilter
              menuLabel="Status"
              value={searching ? "all" : (search.filter ?? "all")}
              options={filterOptions}
              labels={filterLabels}
              disabled={searching}
              onChange={(value) => onSearchChange({ filter: value === "all" ? undefined : value })}
            />
          ),
          exportAction: {
            onClick: () => void exportAll(),
            exporting: exportingAll,
            disabled: exportingSelected,
            count: exportedAllCount,
          },
          showColumns: true,
        }}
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
          <DataTableFooter
            count={
              pages.rows && {
                rowsShown: pages.rows.length,
                rowsTotal: null,
                noun: { singular: "payment", plural: "payments" },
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
    </Stack>
  );
}

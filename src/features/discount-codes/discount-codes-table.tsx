import { pick } from "convex-helpers";
import {
  DateTimeField,
  NumberInputField,
  SwitchField,
} from "@/components/forms/dashboard-form-fields";
import { FormFieldset } from "@/components/forms/form-fieldset";
import { useCallback, useMemo, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { useTable } from "@tanstack/react-table";
import type { ColumnDef, ColumnVisibilityState } from "@tanstack/react-table";
import { DicesIcon, PlusIcon, TicketPercentIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { CopyTextButton } from "@/components/copy-text-button";
import { dataTableFeatures } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DataTableFooter } from "@/components/data-table/data-table-footer";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useBulkSelection } from "@/components/data-table/use-bulk-selection";
import { RowActionsCell } from "@/components/data-table/row-actions-cell";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { BULK_ACTION_BATCH_SIZE, batchedRunProgress, runBatched } from "@/lib/run-batched";
import { runClientEffect } from "@/lib/run-client-effect";
import { formatDateTime } from "@/lib/format";
import { centsToPrice, formatPrice, NZD_INPUT_FORMAT } from "@/shared/money";
import type { CappedList } from "@/shared/capped-list";
import { BulkDeleteDialog } from "@/components/bulk-delete-dialog";
import { DeleteDiscountCodeDialog } from "@/features/discount-codes/delete-discount-code-dialog";
import {
  discountCodeFormSchema,
  formStateForCode,
} from "@/features/discount-codes/discount-code-form";
import type { DiscountCodeFormValues } from "@/features/discount-codes/discount-code-form";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import { DISCOUNT_CODE_MIN_LENGTH, generateDiscountCode } from "@/shared/discount-codes";
import { EmptyState } from "@/components/empty-state";
import {
  compareDiscountOffers,
  formatDiscountOffer,
} from "@/features/discount-codes/discount-code-display";
import { useValueAtOpen } from "@/hooks/use-value-at-open";
import { parseValidated } from "@/lib/schema-validator";

function formatUses(code: DiscountCode): string {
  if (code.maxUses === undefined) return `${code.usedCount} used`;

  return `${Math.max(0, code.maxUses - code.usedCount)} of ${code.maxUses} left`;
}

function formatWindow(code: DiscountCode, timeZone: string): string {
  if (code.validFrom === undefined && code.validUntil === undefined) return "Always";

  if (code.validFrom !== undefined && code.validUntil !== undefined) {
    return `${formatDateTime(code.validFrom, timeZone)} – ${formatDateTime(code.validUntil, timeZone)}`;
  }

  if (code.validFrom !== undefined) return `From ${formatDateTime(code.validFrom, timeZone)}`;

  return `Until ${formatDateTime(code.validUntil ?? 0, timeZone)}`;
}

function DiscountCodeFormFields({
  ticketPriceCents,
  timeZone,
}: {
  ticketPriceCents: number;
  timeZone: string;
}) {
  const form = useAppFormContext({ defaultValues: formStateForCode(timeZone) });

  return (
    <>
      <form.AppField name="code">
        {(field) => (
          <field.TextField
            id="discount-code"
            label="Code"
            required
            autoFocus
            autoCapitalize="characters"
            description={`At least ${DISCOUNT_CODE_MIN_LENGTH} characters: letters, digits, - or _`}
            endAddon={
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Generate a random code"
                      onClick={() => field.handleChange(generateDiscountCode())}
                    />
                  }
                >
                  <DicesIcon />
                </TooltipTrigger>
                <TooltipPopup>Generate a random code</TooltipPopup>
              </Tooltip>
            }
          />
        )}
      </form.AppField>
      <form.AppField name="type">
        {(field) => (
          <field.SelectField
            id="discount-type"
            label="Type"
            placeholder="Select type"
            options={[
              { label: "Percent off", value: "percent" },
              { label: "Amount off", value: "amount" },
              { label: "Free ticket", value: "free" },
            ]}
          />
        )}
      </form.AppField>
      <form.Subscribe selector={(state) => state.values.type}>
        {(type) =>
          type === "free" ? null : (
            <form.AppField name="value">
              {() => (
                <NumberInputField
                  id="discount-value"
                  label={
                    type === "percent"
                      ? "Percent (1–100)"
                      : `Amount off (max ${formatPrice(ticketPriceCents)})`
                  }
                  min={type === "percent" ? 1 : 0.01}
                  max={type === "percent" ? 100 : centsToPrice(ticketPriceCents)}
                  step={type === "percent" ? 1 : 0.01}
                  format={type === "percent" ? undefined : NZD_INPUT_FORMAT}
                  required
                />
              )}
            </form.AppField>
          )
        }
      </form.Subscribe>
      <form.AppField name="maxUses">
        {() => (
          <NumberInputField
            id="discount-max-uses"
            label="Max uses (optional)"
            min={1}
            step={1}
            placeholder="Unlimited"
          />
        )}
      </form.AppField>
      <FormFieldset legend="Validity">
        <form.AppField name="validFrom">
          {() => (
            <DateTimeField
              id="discount-valid-from"
              label="From (optional)"
              description="Leave blank to open immediately."
            />
          )}
        </form.AppField>
        <form.AppField name="validUntil">
          {() => (
            <DateTimeField
              id="discount-valid-until"
              label="Until (optional)"
              description="Leave blank to never expire."
            />
          )}
        </form.AppField>
      </FormFieldset>
      <form.AppField name="active">
        {() => <SwitchField id="discount-active" label="Active" inline />}
      </form.AppField>
    </>
  );
}

function DiscountCodeDialog({
  eventId,
  ticketPriceCents,
  timeZone,
  code,
  open,
  onOpenChange,
}: {
  eventId: Id<"events">;
  ticketPriceCents: number;
  timeZone: string;
  code?: DiscountCode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const create = useMutation(api.discountCodes.create);
  const update = useMutation(api.discountCodes.update);
  const opened = useValueAtOpen(open, code);
  const schema = discountCodeFormSchema(ticketPriceCents, timeZone, opened);

  return (
    <FormDialog<DiscountCodeFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title={code ? "Edit discount code" : "New discount code"}
      size="sm"
      submitLabel={code ? "Save changes" : "Create code"}
      errorLabel="Could not save discount. Try again."
      requireDirty={Boolean(code)}
      defaultValues={formStateForCode(timeZone, opened)}
      validators={{ onSubmit: schema }}
      onSubmit={async ({ value }) => {
        const parsed = parseValidated(schema, value);

        if (opened) {
          await update({
            ...parsed,
            discountCodeId: opened._id,
            maxUses: parsed.maxUses ?? null,
            validFrom: parsed.validFrom ?? null,
            validUntil: parsed.validUntil ?? null,
            opened: pick(opened, [
              "code",
              "type",
              "value",
              "maxUses",
              "validFrom",
              "validUntil",
              "active",
            ]),
          });
        } else {
          await create({ ...parsed, eventId });
        }

        toast.success(code ? "Discount updated" : "Discount created");
      }}
    >
      <DiscountCodeFormFields ticketPriceCents={ticketPriceCents} timeZone={timeZone} />
    </FormDialog>
  );
}

function ActionsCell({
  code,
  eventId,
  ticketPriceCents,
  timeZone,
}: {
  code: DiscountCode;
  eventId: Id<"events">;
  ticketPriceCents: number;
  timeZone: string;
}) {
  return (
    <RowActionsCell
      renderEdit={({ open, onOpenChange }) => (
        <DiscountCodeDialog
          eventId={eventId}
          ticketPriceCents={ticketPriceCents}
          timeZone={timeZone}
          code={code}
          open={open}
          onOpenChange={onOpenChange}
        />
      )}
      renderDelete={({ open, onOpenChange }) => (
        <DeleteDiscountCodeDialog code={code} open={open} onOpenChange={onOpenChange} />
      )}
    />
  );
}

function buildColumns(
  eventId: Id<"events">,
  ticketPriceCents: number,
  timeZone: string,
  onToggleActive: (discountCodeId: Id<"discountCodes">, active: boolean) => void,
): ColumnDef<DataTableFeatures, DiscountCode>[] {
  return [
    selectionColumn<DiscountCode>(),
    {
      accessorKey: "code",
      meta: { label: "Code", className: "w-full" },
      header: ({ column }) => <SortableHeader label="Code" column={column} />,
      cell: ({ row }) => <CopyTextButton subject="code" value={row.original.code} />,
    },
    {
      id: "offer",
      accessorKey: "value",
      sortFn: (rowA, rowB) => compareDiscountOffers(rowA.original, rowB.original),
      meta: { label: "Offer", className: "w-28" },
      header: ({ column }) => <SortableHeader label="Offer" column={column} />,
      cell: ({ row }) => (
        <span className="text-sm tabular-nums">{formatDiscountOffer(row.original)}</span>
      ),
    },
    {
      id: "window",
      meta: { label: "Window", className: "w-48" },
      header: "Window",
      cell: ({ row }) => <span className="text-sm">{formatWindow(row.original, timeZone)}</span>,
    },
    {
      id: "uses",
      meta: { label: "Uses left", className: "w-28" },
      header: "Uses left",
      cell: ({ row }) => <span className="text-sm tabular-nums">{formatUses(row.original)}</span>,
    },
    {
      accessorKey: "active",
      meta: { label: "Active", className: "w-24" },
      header: "Active",
      cell: ({ row }) => (
        <Switch
          checked={row.original.active}
          onCheckedChange={(active) => onToggleActive(row.original._id, active)}
        />
      ),
    },
    {
      id: "actions",
      meta: { className: "w-12", label: "Actions" },
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => (
        <ActionsCell
          code={row.original}
          eventId={eventId}
          ticketPriceCents={ticketPriceCents}
          timeZone={timeZone}
        />
      ),
    },
  ];
}

/** Renders an Event's Discount Codes with create, edit, delete, activation toggles and batched bulk actions over a capped list, showing and reading validity windows in the Organisation's `timeZone`. */
export function DiscountCodesDataTable({
  eventId,
  ticketPriceCents,
  list,
  timeZone,
}: {
  eventId: Id<"events">;
  ticketPriceCents: number;
  list: CappedList<DiscountCode>;
  timeZone: string;
}) {
  const convex = useConvex();
  const toggleActive = useMutation(api.discountCodes.toggleActive);
  const setActiveMany = useMutation(api.discountCodes.setActiveMany);
  const removeMany = useMutation(api.discountCodes.removeMany);
  const [createOpen, setCreateOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkPending, setBulkPending] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});

  const onToggleActive = useCallback(
    (discountCodeId: Id<"discountCodes">, active: boolean) => {
      void toggleActive({ discountCodeId, active }).catch((cause: unknown) => {
        toastError(cause, "Could not update discount. Try again.");
      });
    },
    [toggleActive],
  );

  const columns = useMemo(
    () => buildColumns(eventId, ticketPriceCents, timeZone, onToggleActive),
    [eventId, ticketPriceCents, timeZone, onToggleActive],
  );

  const table = useTable({
    features: dataTableFeatures,
    data: list.rows,
    columns,
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
    enableRowSelection: true,
    getRowId: (row) => row._id,
  });

  const { selectedIds, selectedCount, clearSelection, setSelectedIds } = useBulkSelection(table);

  async function bulkSetActive(active: boolean) {
    const action = active ? "activated" : "deactivated";

    setBulkPending(true);

    try {
      const result = batchedRunProgress(
        await runClientEffect(
          runBatched(convex, selectedIds, BULK_ACTION_BATCH_SIZE, (batch, auditBatchId) =>
            setActiveMany({ auditBatchId, discountCodeIds: batch, active }),
          ),
        ),
      );

      if (result.remainingIds.length > 0) {
        setSelectedIds(result.remainingIds);
        toast.warning(
          `${result.completedIds.length} of ${selectedIds.length} discount code(s) ${action}. ${result.remainingIds.length} still selected.`,
          result.failureReason,
        );

        return;
      }

      clearSelection();
      toast.success(`${selectedIds.length} discount code(s) ${action}`);
    } catch (cause) {
      toastError(
        cause,
        active
          ? "Could not activate discounts. Try again."
          : "Could not deactivate discounts. Try again.",
      );
    } finally {
      setBulkPending(false);
    }
  }

  return (
    <DataTablePage
      footer={
        <DataTableFooter
          count={{
            rowsShown: table.getFilteredRowModel().rows.length,
            rowsTotal: list.total,
            cappedRows: list.truncated ? list.rows.length : undefined,
            noun: { singular: "code", plural: "codes" },
          }}
        />
      }
      toolbar={{
        primary: (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <PlusIcon />
            Add code
          </Button>
        ),
        showColumns: true,
      }}
      bulkBar={
        <BulkActionsBar
          selectedCount={selectedCount}
          onDelete={() => setBulkDeleteOpen(true)}
          deleteDisabled={bulkPending}
        >
          <Button
            variant="outline"
            size="sm"
            disabled={bulkPending}
            onClick={() => void bulkSetActive(true)}
          >
            Activate
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={bulkPending}
            onClick={() => void bulkSetActive(false)}
          >
            Deactivate
          </Button>
        </BulkActionsBar>
      }
      table={table}
      emptyState={
        <EmptyState
          icon={TicketPercentIcon}
          title="No discount codes yet"
          action={
            <Button size="sm" variant="outline" onClick={() => setCreateOpen(true)}>
              <PlusIcon />
              Add code
            </Button>
          }
        />
      }
    >
      <DiscountCodeDialog
        eventId={eventId}
        ticketPriceCents={ticketPriceCents}
        timeZone={timeZone}
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
      <BulkDeleteDialog
        count={selectedIds.length}
        noun="discount code"
        description="This will permanently delete the selected discount codes. This cannot be undone."
        confirmLabel="Delete codes"
        errorLabel="Could not delete discounts"
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDelete={() =>
          runClientEffect(
            runBatched(convex, selectedIds, BULK_ACTION_BATCH_SIZE, (batch, auditBatchId) =>
              removeMany({ auditBatchId, discountCodeIds: batch }),
            ),
          )
        }
        onDeleted={clearSelection}
        onPartial={setSelectedIds}
      />
    </DataTablePage>
  );
}

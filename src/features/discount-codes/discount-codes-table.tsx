import { useCallback, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { type ColumnDef, useTable } from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { type DataTableFeatures, dataTableFeatures } from "@/components/ui/data-table";
import { Switch } from "@/components/ui/switch";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { BulkActionsBar } from "@/components/data-table/bulk-actions-bar";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { selectionColumn } from "@/components/data-table/selection-column";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { useBulkSelection } from "@/components/data-table/use-bulk-selection";
import { RowActionsCell } from "@/components/data-table/row-actions-cell";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { describeListCount } from "@/lib/describe-list-count";
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { formatDateTime, formatPrice } from "@/lib/format";
import { toastError } from "@/lib/toast";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import type { CappedList } from "@/shared/capped-list";
import { BulkDeleteDiscountCodesDialog } from "@/features/discount-codes/bulk-delete-discount-codes-dialog";
import { DeleteDiscountCodeDialog } from "@/features/discount-codes/delete-discount-code-dialog";
import {
  type DiscountCodeFormValues,
  discountCodeFormSchema,
  formStateForCode,
} from "@/features/discount-codes/discount-code-form";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";

function formatValue(code: DiscountCode): string {
  if (code.type === "free") return "Free";

  if (code.type === "percent") return `${code.value}% off`;

  return `${formatPrice(code.value)} off`;
}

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

function DiscountCodeFormFields({ ticketPriceCents }: { ticketPriceCents: number }) {
  const form = useAppFormContext({ defaultValues: formStateForCode() });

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
              {(field) => (
                <field.TextField
                  id="discount-value"
                  label={
                    type === "percent"
                      ? "Percent (1–100)"
                      : `Amount off (max ${formatPrice(ticketPriceCents)})`
                  }
                  type="number"
                  min={type === "percent" ? 1 : 0.01}
                  max={type === "percent" ? 100 : ticketPriceCents / 100}
                  step={type === "percent" ? 1 : 0.01}
                  required
                />
              )}
            </form.AppField>
          )
        }
      </form.Subscribe>
      <form.AppField name="maxUses">
        {(field) => (
          <field.TextField
            id="discount-max-uses"
            label="Max uses (optional)"
            type="number"
            min={1}
            placeholder="Unlimited"
          />
        )}
      </form.AppField>
      <form.AppField name="validFrom">
        {(field) => (
          <field.TextField
            id="discount-valid-from"
            label="Valid from (optional)"
            type="datetime-local"
            description="Leave blank to open immediately."
          />
        )}
      </form.AppField>
      <form.AppField name="validUntil">
        {(field) => (
          <field.TextField
            id="discount-valid-until"
            label="Valid until (optional)"
            type="datetime-local"
            description="Leave blank to never expire."
          />
        )}
      </form.AppField>
      <form.AppField name="active">
        {(field) => <field.SwitchField id="discount-active" label="Active" inline />}
      </form.AppField>
    </>
  );
}

function DiscountCodeDialog({
  eventId,
  ticketPriceCents,
  code,
  open,
  onOpenChange,
}: {
  eventId: Id<"events">;
  ticketPriceCents: number;
  code?: DiscountCode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const create = useMutation(api.discountCodes.create);
  const update = useMutation(api.discountCodes.update);
  const schema = discountCodeFormSchema(ticketPriceCents, code);

  return (
    <FormDialog<DiscountCodeFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title={code ? "Edit discount code" : "New discount code"}
      contentClassName="sm:max-w-md"
      submitLabel={code ? "Save changes" : "Create code"}
      errorLabel="Could not save discount"
      requireDirty={Boolean(code)}
      defaultValues={formStateForCode(code)}
      getDefaultValues={() => formStateForCode(code)}
      validators={{ onSubmit: schema }}
      onSubmit={async ({ value }) => {
        const parsed = schema.parse(value);

        if (code) {
          await update({
            ...parsed,
            discountCodeId: code._id,
            maxUses: parsed.maxUses ?? null,
            validFrom: parsed.validFrom ?? null,
            validUntil: parsed.validUntil ?? null,
          });
        } else {
          await create({ ...parsed, eventId });
        }

        toast.success(code ? "Discount updated" : "Discount created");
      }}
    >
      <DiscountCodeFormFields ticketPriceCents={ticketPriceCents} />
    </FormDialog>
  );
}

function ActionsCell({
  code,
  eventId,
  ticketPriceCents,
}: {
  code: DiscountCode;
  eventId: Id<"events">;
  ticketPriceCents: number;
}) {
  return (
    <RowActionsCell
      renderEdit={({ open, onOpenChange }) => (
        <DiscountCodeDialog
          eventId={eventId}
          ticketPriceCents={ticketPriceCents}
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

function ActiveCell({
  code,
  onToggle,
}: {
  code: DiscountCode;
  onToggle: (discountCodeId: Id<"discountCodes">, active: boolean) => void;
}) {
  return <Switch checked={code.active} onCheckedChange={(active) => onToggle(code._id, active)} />;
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
      meta: { label: "Code" },
      header: ({ column }) => <SortableHeader label="Code" column={column} />,
      cell: ({ row }) => <span className="font-mono text-sm">{row.original.code}</span>,
    },
    {
      accessorKey: "type",
      meta: { label: "Type" },
      header: ({ column }) => <SortableHeader label="Type" column={column} />,
      cell: ({ row }) => <span className="text-sm capitalize">{row.original.type}</span>,
    },
    {
      id: "value",
      meta: { label: "Value" },
      header: "Value",
      cell: ({ row }) => <span className="text-sm">{formatValue(row.original)}</span>,
    },
    {
      id: "window",
      meta: { label: "Window" },
      header: "Window",
      cell: ({ row }) => <span className="text-sm">{formatWindow(row.original, timeZone)}</span>,
    },
    {
      id: "uses",
      meta: { label: "Uses left" },
      header: "Uses left",
      cell: ({ row }) => <span className="text-sm tabular-nums">{formatUses(row.original)}</span>,
    },
    {
      accessorKey: "active",
      meta: { label: "Active" },
      header: "Active",
      cell: ({ row }) => <ActiveCell code={row.original} onToggle={onToggleActive} />,
    },
    {
      id: "actions",
      meta: { className: "w-12", label: "Actions" },
      enableSorting: false,
      cell: ({ row }) => (
        <ActionsCell code={row.original} eventId={eventId} ticketPriceCents={ticketPriceCents} />
      ),
    },
  ];
}

export function DiscountCodesDataTable({
  eventId,
  ticketPriceCents,
  list,
}: {
  eventId: Id<"events">;
  ticketPriceCents: number;
  list: CappedList<DiscountCode>;
}) {
  const toggleActive = useMutation(api.discountCodes.toggleActive);
  const setActiveMany = useMutation(api.discountCodes.setActiveMany);
  const timeZone = useOrgTimeZone();
  const [createOpen, setCreateOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkPending, setBulkPending] = useState(false);

  const onToggleActive = useCallback(
    (discountCodeId: Id<"discountCodes">, active: boolean) => {
      void toggleActive({ discountCodeId, active }).catch((cause: unknown) => {
        toastError(cause, "Could not update discount");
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
    enableRowSelection: true,
    getRowId: (row) => row._id,
  });

  const { selectedIds, selectedCount, clearSelection, setSelectedIds } = useBulkSelection(table);

  async function bulkSetActive(active: boolean) {
    const action = active ? "activated" : "deactivated";

    setBulkPending(true);

    try {
      const result = await runBatched(selectedIds, BULK_ACTION_BATCH_SIZE, (batch) =>
        setActiveMany({ discountCodeIds: batch, active }),
      );

      if (result.remainingIds.length > 0) {
        setSelectedIds(result.remainingIds);
        toast.warning(
          `${result.completedIds.length} of ${selectedIds.length} discount code(s) ${action}. ${result.remainingIds.length} still selected.`,
        );

        return;
      }

      clearSelection();
      toast.success(`${selectedIds.length} discount code(s) ${action}`);
    } catch (err) {
      toastError(err, active ? "Could not activate discounts" : "Could not deactivate discounts");
    } finally {
      setBulkPending(false);
    }
  }

  return (
    <DataTablePage
      title={describeListCount(list, { singular: "code", plural: "codes" })}
      count={list.rows.length}
      filteredCount={table.getFilteredRowModel().rows.length}
      noun="code(s)"
      toolbar={
        <Button className="ml-auto" onClick={() => setCreateOpen(true)}>
          <HugeiconsIcon icon={PlusSignIcon} size={16} />
          Add code
        </Button>
      }
      bulkBar={
        <BulkActionsBar selectedCount={selectedCount}>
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
          <Button
            variant="destructive"
            size="sm"
            disabled={bulkPending}
            onClick={() => setBulkDeleteOpen(true)}
          >
            <HugeiconsIcon icon={Delete02Icon} size={16} />
            Delete
          </Button>
        </BulkActionsBar>
      }
      table={table}
      emptyState={
        <Empty className="py-8">
          <EmptyHeader>
            <EmptyTitle>No discount codes yet</EmptyTitle>
            <EmptyDescription>
              Add your first code to offer percent, amount, or free ticket discounts at checkout.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      }
    >
      <DiscountCodeDialog
        eventId={eventId}
        ticketPriceCents={ticketPriceCents}
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
      <BulkDeleteDiscountCodesDialog
        discountCodeIds={selectedIds}
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        onDeleted={clearSelection}
        onPartial={setSelectedIds}
      />
    </DataTablePage>
  );
}

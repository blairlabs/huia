import { FormFieldset } from "@/components/forms/form-fieldset";
import { useCallback, useMemo, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { type ColumnDef, type ColumnVisibilityState, useTable } from "@tanstack/react-table";
import { CopyIcon, DicesIcon, PlusIcon, TicketPercentIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/layout";
import { type DataTableFeatures, dataTableFeatures } from "@/components/ui/data-table";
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
import { BULK_ACTION_BATCH_SIZE, runBatched } from "@/lib/run-batched";
import { copyText } from "@/lib/clipboard";
import { formatDateTime } from "@/lib/format";
import { centsToPrice, formatPrice, NZD_INPUT_FORMAT } from "@/shared/money";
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
import { DISCOUNT_CODE_MIN_LENGTH, generateDiscountCode } from "@/shared/discount-codes";
import { EmptyState } from "@/components/empty-state";

function DiscountCodeCell({ code }: { code: string }) {
  async function copyCode() {
    if (await copyText(code)) toast.success(`Copied ${code}`);
    else toast.error("Could not copy the code. Select it to copy manually.");
  }

  return (
    <Row gap={1}>
      <span className="font-mono text-sm select-text">{code}</span>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Copy code ${code}`}
              onClick={() => void copyCode()}
            >
              <CopyIcon aria-hidden="true" />
            </Button>
          }
        />
        <TooltipPopup>Copy code</TooltipPopup>
      </Tooltip>
    </Row>
  );
}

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
            description={`At least ${DISCOUNT_CODE_MIN_LENGTH} characters`}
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
              {(field) => (
                <field.NumberInputField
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
        {(field) => (
          <field.NumberInputField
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
          {(field) => (
            <field.DateTimeField
              id="discount-valid-from"
              label="From (optional)"
              description="Leave blank to open immediately."
            />
          )}
        </form.AppField>
        <form.AppField name="validUntil">
          {(field) => (
            <field.DateTimeField
              id="discount-valid-until"
              label="Until (optional)"
              description="Leave blank to never expire."
            />
          )}
        </form.AppField>
      </FormFieldset>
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
      size="sm"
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
      cell: ({ row }) => <DiscountCodeCell code={row.original.code} />,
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
      enableHiding: false,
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
  const convex = useConvex();
  const toggleActive = useMutation(api.discountCodes.toggleActive);
  const setActiveMany = useMutation(api.discountCodes.setActiveMany);
  const timeZone = useOrgTimeZone();
  const [createOpen, setCreateOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkPending, setBulkPending] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});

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
      const result = await runBatched(
        convex,
        selectedIds,
        BULK_ACTION_BATCH_SIZE,
        (batch, auditBatchId) => setActiveMany({ auditBatchId, discountCodeIds: batch, active }),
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

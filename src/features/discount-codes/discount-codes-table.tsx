import { FormFieldset } from "@/components/forms/form-fieldset";
import { useCallback, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { z } from "zod";
import { type ColumnDef, useTable } from "@tanstack/react-table";
import { PlusIcon, TicketPercentIcon, Trash2Icon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { type DataTableFeatures, dataTableFeatures } from "@/components/ui/data-table";
import { Switch } from "@/components/ui/switch";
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
import {
  dateTimeInputToTimestamp,
  formatDateTime,
  formatPrice,
  priceFromInput,
  priceToInput,
  NZD_INPUT_FORMAT,
} from "@/lib/format";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import type { CappedList } from "@/shared/capped-list";
import { BulkDeleteDiscountCodesDialog } from "@/features/discount-codes/bulk-delete-discount-codes-dialog";
import { DeleteDiscountCodeDialog } from "@/features/discount-codes/delete-discount-code-dialog";
import {
  timestampFromInput,
  timestampToInput,
} from "@/features/discount-codes/discount-code-window";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import { EmptyState } from "@/components/empty-state";

function formatValue(code: DiscountCode): string {
  if (code.type === "free") return "Free";

  if (code.type === "percent") return `${code.value}% off`;

  return `${formatPrice(code.value)} off`;
}

function valueToInput(code?: DiscountCode): string {
  if (!code || code.type === "free") return "";

  return code.type === "percent" ? String(code.value) : priceToInput(code.value);
}

function valueFromInput(type: DiscountCode["type"], input: string): number {
  if (type === "free") return 0;

  return type === "percent" ? Number(input) : priceFromInput(input);
}

type DiscountCodeFormValues = {
  code: string;
  type: DiscountCode["type"];
  value: string;
  maxUses: string;
  validFrom: string;
  validUntil: string;
  active: boolean;
};

function formStateForCode(code?: DiscountCode): DiscountCodeFormValues {
  return {
    code: code?.code ?? "",
    type: code?.type ?? "percent",
    value: valueToInput(code),
    maxUses: code?.maxUses ? String(code.maxUses) : "",
    validFrom: timestampToInput(code?.validFrom),
    validUntil: timestampToInput(code?.validUntil),
    active: code?.active ?? true,
  };
}

function discountCodeSchema(ticketPriceCents: number) {
  return z
    .object({
      code: z
        .string()
        .trim()
        .min(1, "Code is required")
        .transform((value) => value.toUpperCase()),
      type: z.enum(["percent", "amount", "free"]),
      value: z.string(),
      maxUses: z.string(),
      validFrom: z.string(),
      validUntil: z.string(),
      active: z.boolean(),
    })
    .superRefine((form, ctx) => {
      const validFrom = dateTimeInputToTimestamp(form.validFrom);
      const validUntil = dateTimeInputToTimestamp(form.validUntil);

      if (form.validFrom.trim() && validFrom === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "Choose a valid start date and time",
          path: ["validFrom"],
        });
      }

      if (form.validUntil.trim() && validUntil === undefined) {
        ctx.addIssue({
          code: "custom",
          message: "Choose a valid end date and time",
          path: ["validUntil"],
        });
      }

      if (validFrom !== undefined && validUntil !== undefined && validFrom >= validUntil) {
        ctx.addIssue({
          code: "custom",
          message: "End must be after the start",
          path: ["validUntil"],
        });
      }

      if (form.maxUses.trim()) {
        const maxUses = Number(form.maxUses);

        if (!Number.isFinite(maxUses) || !Number.isInteger(maxUses) || maxUses < 1) {
          ctx.addIssue({
            code: "custom",
            message: "Max uses must be at least 1",
            path: ["maxUses"],
          });
        }
      }

      if (form.type === "free") return;

      const trimmedValue = form.value.trim();

      if (!trimmedValue) {
        ctx.addIssue({ code: "custom", message: "Value is required", path: ["value"] });

        return;
      }

      if (form.type === "percent") {
        const percent = Number(trimmedValue);

        if (!Number.isFinite(percent) || percent < 1 || percent > 100) {
          ctx.addIssue({
            code: "custom",
            message: "Enter a percent between 1 and 100",
            path: ["value"],
          });
        }

        return;
      }

      const amountCents = priceFromInput(trimmedValue);

      if (amountCents <= 0 || amountCents > ticketPriceCents) {
        ctx.addIssue({
          code: "custom",
          message: `Amount must be between $0.01 and ${formatPrice(ticketPriceCents)}`,
          path: ["value"],
        });
      }
    });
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
                <field.NumberInputField
                  id="discount-value"
                  label={
                    type === "percent"
                      ? "Percent (1–100)"
                      : `Amount off (max ${formatPrice(ticketPriceCents)})`
                  }
                  min={type === "percent" ? 1 : 0.01}
                  max={type === "percent" ? 100 : ticketPriceCents / 100}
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
  const schema = discountCodeSchema(ticketPriceCents);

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
        const type = parsed.type;
        const discountValue = valueFromInput(type, parsed.value);
        const maxUses = parsed.maxUses.trim() ? Number(parsed.maxUses) : undefined;
        const validFrom = timestampFromInput(parsed.validFrom, code?.validFrom);
        const validUntil = timestampFromInput(parsed.validUntil, code?.validUntil);

        if (code) {
          await update({
            discountCodeId: code._id,
            code: parsed.code,
            type,
            value: discountValue,
            maxUses: maxUses ?? null,
            validFrom: validFrom ?? null,
            validUntil: validUntil ?? null,
            active: parsed.active,
          });
        } else {
          await create({
            eventId,
            code: parsed.code,
            type,
            value: discountValue,
            maxUses,
            validFrom,
            validUntil,
            active: parsed.active,
          });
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
          <PlusIcon size={16} />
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
            variant="destructive-outline"
            size="sm"
            disabled={bulkPending}
            onClick={() => setBulkDeleteOpen(true)}
          >
            <Trash2Icon size={16} />
            Delete
          </Button>
        </BulkActionsBar>
      }
      table={table}
      emptyState={
        <EmptyState
          icon={TicketPercentIcon}
          title="No discount codes yet"
          description="Add your first code to offer percent, amount, or free ticket discounts at checkout."
          action={
            <Button size="sm" variant="outline" onClick={() => setCreateOpen(true)}>
              <PlusIcon size={16} />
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

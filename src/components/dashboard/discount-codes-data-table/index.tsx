import { useCallback, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { type ColumnDef, type RowSelectionState, useTable } from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, PlusSignIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableFeatures, dataTableFeatures } from "@/components/ui/data-table";
import { Switch } from "@/components/ui/switch";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { BulkActionsBar } from "@/components/dashboard/data-table/bulk-actions-bar";
import { selectionColumn } from "@/components/dashboard/data-table/selection-column";
import { SortableHeader } from "@/components/dashboard/data-table/sortable-header";
import { editDeleteActions, RowActionsMenu } from "@/components/dashboard/row-actions-menu";
import { FormDialog } from "@/components/dashboard/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { chunk } from "@/lib/chunk";
import { describeListCount } from "@/lib/describe-list-count";
import { formatPrice, priceFromInput, priceToInput } from "@/lib/format";
import { toastError } from "@/lib/toast";
import type { CappedList } from "@/convex/lib/cappedList";
import { BulkDeleteDiscountCodesDialog } from "./bulk-delete-discount-codes-dialog";
import { DeleteDiscountCodeDialog } from "./delete-discount-code-dialog";
import type { DiscountCode } from "./types";

const BULK_ACTION_BATCH_SIZE = 100;
type BulkActionResult = { clearSelection: boolean };
type SetActiveMany = (args: {
  discountCodeIds: Id<"discountCodes">[];
  active: boolean;
}) => Promise<unknown>;
type BulkSetActiveSummary = {
  completedCount: number;
  error?: unknown;
  remainingIds: Id<"discountCodes">[];
};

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
  active: boolean;
};

function formStateForCode(code?: DiscountCode): DiscountCodeFormValues {
  return {
    code: code?.code ?? "",
    type: code?.type ?? "percent",
    value: valueToInput(code),
    maxUses: code?.maxUses ? String(code.maxUses) : "",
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
      active: z.boolean(),
    })
    .superRefine((form, ctx) => {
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
  const max = code.maxUses ?? "∞";
  return `${code.usedCount} / ${max}`;
}

function selectionForIds(ids: Id<"discountCodes">[]): RowSelectionState {
  return Object.fromEntries(ids.map((id) => [id, true]));
}

async function setActiveDiscountCodeBatches(
  selectedIds: Id<"discountCodes">[],
  active: boolean,
  setActiveMany: SetActiveMany,
): Promise<BulkSetActiveSummary> {
  const completedIds = new Set<Id<"discountCodes">>();

  for (const discountCodeIds of chunk(selectedIds, BULK_ACTION_BATCH_SIZE)) {
    const error = await setActiveMany({ discountCodeIds, active }).then(
      () => null,
      (err: unknown) => err,
    );
    if (error) {
      return {
        completedCount: completedIds.size,
        error,
        remainingIds: selectedIds.filter((id) => !completedIds.has(id)),
      };
    }

    for (const discountCodeId of discountCodeIds) completedIds.add(discountCodeId);
  }

  return { completedCount: selectedIds.length, remainingIds: [] };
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
          <field.NativeSelectField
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

        if (code) {
          await update({
            discountCodeId: code._id,
            code: parsed.code,
            type,
            value: discountValue,
            maxUses: maxUses ?? null,
            active: parsed.active,
          });
        } else {
          await create({
            eventId,
            code: parsed.code,
            type,
            value: discountValue,
            maxUses,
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
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="flex justify-end">
      <RowActionsMenu
        actions={editDeleteActions(
          () => setEditOpen(true),
          () => setDeleteOpen(true),
        )}
      />
      <DiscountCodeDialog
        eventId={eventId}
        ticketPriceCents={ticketPriceCents}
        code={code}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      <DeleteDiscountCodeDialog code={code} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </div>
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
  onToggleActive: (discountCodeId: Id<"discountCodes">, active: boolean) => void,
): ColumnDef<DataTableFeatures, DiscountCode, unknown>[] {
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
      id: "uses",
      meta: { label: "Uses" },
      header: "Uses",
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
  const [createOpen, setCreateOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkPending, setBulkPending] = useState(false);

  const onToggleActive = useCallback(
    (discountCodeId: Id<"discountCodes">, active: boolean) => {
      void toggleActive({ discountCodeId, active }).catch((err: unknown) => {
        toastError(err, "Could not update discount");
      });
    },
    [toggleActive],
  );

  const columns = useMemo(
    () => buildColumns(eventId, ticketPriceCents, onToggleActive),
    [eventId, ticketPriceCents, onToggleActive],
  );

  const table = useTable({
    features: dataTableFeatures,
    data: list.rows,
    columns,
    state: { rowSelection },
    onRowSelectionChange: setRowSelection,
    enableRowSelection: true,
    getRowId: (row) => row._id,
  });

  const selectedIds = table
    .getFilteredSelectedRowModel()
    .rows.map((row) => row.original._id as Id<"discountCodes">);

  async function runBulkAction(
    action: () => Promise<BulkActionResult | void>,
    errorMessage: string,
  ) {
    setBulkPending(true);
    try {
      const result = await action();
      if (result?.clearSelection !== false) setRowSelection({});
    } catch (err) {
      toastError(err, errorMessage);
    } finally {
      setBulkPending(false);
    }
  }

  async function bulkSetActive(active: boolean) {
    const action = active ? "activated" : "deactivated";

    await runBulkAction(
      async () => {
        const result = await setActiveDiscountCodeBatches(selectedIds, active, setActiveMany);
        if (result.error) {
          if (result.completedCount === 0) throw result.error;

          setRowSelection(selectionForIds(result.remainingIds));
          toast.warning(
            `${result.completedCount} of ${selectedIds.length} discount code(s) ${action}. ${result.remainingIds.length} still selected.`,
          );
          return { clearSelection: false };
        }

        toast.success(`${selectedIds.length} discount code(s) ${action}`);
      },
      active ? "Could not activate discounts" : "Could not deactivate discounts",
    );
  }

  return (
    <Stack gap={4}>
      <Row className="justify-between">
        <Text variant="muted">
          {describeListCount(list, { singular: "code", plural: "codes" })}
        </Text>
        <Button onClick={() => setCreateOpen(true)}>
          <HugeiconsIcon icon={PlusSignIcon} size={16} />
          Add code
        </Button>
      </Row>

      <BulkActionsBar selectedCount={selectedIds.length}>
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

      <DataTable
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
      />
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
        onDeleted={() => setRowSelection({})}
      />
    </Stack>
  );
}

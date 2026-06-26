import { useCallback, useMemo, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import {
  type ColumnDef,
  type RowSelectionState,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Delete02Icon,
  Edit02Icon,
  MoreHorizontalIcon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { DataTable } from "@/components/ui/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { BulkActionsBar } from "@/components/dashboard/data-table/bulk-actions-bar";
import { selectionColumn } from "@/components/dashboard/data-table/selection-column";
import { SortableHeader } from "@/components/dashboard/data-table/sortable-header";
import { chunk } from "@/lib/chunk";
import { formatPrice, priceFromInput, priceToInput } from "@/lib/format";
import { toastError } from "@/lib/toast";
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

function formStateForCode(code?: DiscountCode) {
  return {
    code: code?.code ?? "",
    type: code?.type ?? ("percent" as DiscountCode["type"]),
    value:
      code && code.type !== "free"
        ? code.type === "percent"
          ? String(code.value)
          : priceToInput(code.value)
        : "",
    maxUses: code?.maxUses ? String(code.maxUses) : "",
    active: code?.active ?? true,
  };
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
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState(() => formStateForCode(code));

  function reset() {
    setForm(formStateForCode(code));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const type = form.type as DiscountCode["type"];
      const value =
        type === "free" ? 0 : type === "percent" ? Number(form.value) : priceFromInput(form.value);
      const maxUses = form.maxUses.trim() ? Number(form.maxUses) : undefined;

      if (code) {
        await update({
          discountCodeId: code._id,
          code: form.code,
          type,
          value,
          maxUses: maxUses ?? null,
          active: form.active,
        });
      } else {
        await create({
          eventId,
          code: form.code,
          type,
          value,
          maxUses,
          active: form.active,
        });
      }
      onOpenChange(false);
      toast.success(code ? "Discount updated" : "Discount created");
    } catch (err) {
      toastError(err, "Could not save discount");
    } finally {
      setPending(false);
    }
  }

  const showValue = form.type !== "free";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) reset();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{code ? "Edit discount code" : "New discount code"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Stack gap={2}>
            <Label htmlFor="discount-code">Code</Label>
            <Input
              id="discount-code"
              value={form.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              required
              autoFocus
            />
          </Stack>
          <Stack gap={2}>
            <Label htmlFor="discount-type">Type</Label>
            <NativeSelect
              id="discount-type"
              value={form.type}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  type: e.target.value as DiscountCode["type"],
                }))
              }
            >
              <NativeSelectOption value="percent">Percent off</NativeSelectOption>
              <NativeSelectOption value="amount">Amount off</NativeSelectOption>
              <NativeSelectOption value="free">Free ticket</NativeSelectOption>
            </NativeSelect>
          </Stack>
          {showValue ? (
            <Stack gap={2}>
              <Label htmlFor="discount-value">
                {form.type === "percent"
                  ? "Percent (1–100)"
                  : `Amount off (max ${formatPrice(ticketPriceCents)})`}
              </Label>
              <Input
                id="discount-value"
                type="number"
                min={form.type === "percent" ? 1 : 0.01}
                max={form.type === "percent" ? 100 : ticketPriceCents / 100}
                step={form.type === "percent" ? 1 : 0.01}
                value={form.value}
                onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
                required
              />
            </Stack>
          ) : null}
          <Stack gap={2}>
            <Label htmlFor="discount-max-uses">Max uses (optional)</Label>
            <Input
              id="discount-max-uses"
              type="number"
              min={1}
              value={form.maxUses}
              onChange={(e) => setForm((f) => ({ ...f, maxUses: e.target.value }))}
              placeholder="Unlimited"
            />
          </Stack>
          <Row className="justify-between">
            <Label htmlFor="discount-active">Active</Label>
            <Switch
              id="discount-active"
              checked={form.active}
              onCheckedChange={(active) => setForm((f) => ({ ...f, active }))}
            />
          </Row>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : code ? "Save changes" : "Create code"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
  const remove = useMutation(api.discountCodes.remove);
  const [editOpen, setEditOpen] = useState(false);

  async function onDelete() {
    if (!window.confirm(`Delete code ${code.code}?`)) return;
    try {
      await remove({ discountCodeId: code._id });
      toast.success("Discount deleted");
    } catch (err) {
      toastError(err, "Could not delete discount");
    }
  }

  return (
    <div className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon-sm" title="Actions">
              <HugeiconsIcon icon={MoreHorizontalIcon} size={16} />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuLabel>Actions</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setEditOpen(true)}>
            <HugeiconsIcon icon={Edit02Icon} size={16} />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <HugeiconsIcon icon={Delete02Icon} size={16} />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DiscountCodeDialog
        eventId={eventId}
        ticketPriceCents={ticketPriceCents}
        code={code}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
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
): ColumnDef<DiscountCode, unknown>[] {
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
  codes,
}: {
  eventId: Id<"events">;
  ticketPriceCents: number;
  codes: DiscountCode[];
}) {
  const toggleActive = useMutation(api.discountCodes.toggleActive);
  const removeMany = useMutation(api.discountCodes.removeMany);
  const setActiveMany = useMutation(api.discountCodes.setActiveMany);
  const [createOpen, setCreateOpen] = useState(false);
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

  const table = useReactTable({
    data: codes,
    columns,
    state: { rowSelection },
    onRowSelectionChange: setRowSelection,
    enableRowSelection: true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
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

  async function bulkDelete() {
    if (!window.confirm(`Delete ${selectedIds.length} discount code(s)?`)) return;
    await runBulkAction(async () => {
      for (const discountCodeIds of chunk(selectedIds, BULK_ACTION_BATCH_SIZE)) {
        await removeMany({ discountCodeIds });
      }
      toast.success(`${selectedIds.length} discount code(s) deleted`);
    }, "Could not delete discounts");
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
        <Text variant="muted">{codes.length} code(s)</Text>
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
          onClick={() => void bulkDelete()}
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
    </Stack>
  );
}

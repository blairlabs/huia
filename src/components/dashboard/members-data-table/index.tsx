import { useMemo, useState } from "react";
import {
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
  type VisibilityState,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Edit02Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataTable } from "@/components/ui/data-table";
import { Row, Stack } from "@/components/layout";
import { EntityAvatar } from "@/components/entity-avatar";
import { ColumnRadioFilter } from "@/components/dashboard/data-table/column-radio-filter";
import { ColumnVisibilityToggle } from "@/components/dashboard/data-table/column-visibility-toggle";
import { FilteredCount } from "@/components/dashboard/data-table/filtered-count";
import { getColumnFilterValue } from "@/components/dashboard/data-table/get-column-filter-value";
import { SortableHeader } from "@/components/dashboard/data-table/sortable-header";
import { RemoveMemberDialog } from "@/components/dashboard/remove-member-dialog";
import { EditMemberDialog } from "./edit-member-dialog";
import { getMemberDisplayName } from "./member-display";
import type { Member } from "./types";

function MemberCell({ member }: { member: Member }) {
  const name = getMemberDisplayName(member);
  const email = member.user?.email;

  return (
    <Row gap={2}>
      <EntityAvatar
        className="size-7"
        seed={email ?? member._id}
        name={name}
        src={member.user?.profilePictureUrl}
      />
      <Stack gap={0}>
        <span className="text-sm font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{email}</span>
      </Stack>
    </Row>
  );
}

function ActionsCell({ member, currentUserId }: { member: Member; currentUserId: Id<"users"> }) {
  const [editOpen, setEditOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const isSelf = currentUserId === member.userId;
  const memberName = getMemberDisplayName(member);

  if (isSelf) return null;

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
          <DropdownMenuItem variant="destructive" onClick={() => setRemoveOpen(true)}>
            <HugeiconsIcon icon={Delete02Icon} size={16} />
            Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EditMemberDialog member={member} open={editOpen} onOpenChange={setEditOpen} />
      <RemoveMemberDialog
        membershipId={member._id}
        memberName={memberName}
        open={removeOpen}
        onOpenChange={setRemoveOpen}
      />
    </div>
  );
}

const memberColumn: ColumnDef<Member, unknown> = {
  id: "member",
  meta: { label: "Member" },
  accessorFn: (row) => getMemberDisplayName(row),
  header: ({ column }) => <SortableHeader label="Member" column={column} />,
  cell: ({ row }) => <MemberCell member={row.original} />,
};

const roleColumn: ColumnDef<Member, unknown> = {
  accessorKey: "role",
  meta: { label: "Role" },
  header: ({ column }) => <SortableHeader label="Role" column={column} />,
  cell: ({ row }) => <span className="text-sm capitalize">{row.getValue("role")}</span>,
  filterFn: (row, _columnId, filterValue: string) => {
    if (filterValue === "all") return true;
    return row.original.role === filterValue;
  },
};

const statusColumn: ColumnDef<Member, unknown> = {
  accessorKey: "status",
  meta: { label: "Status" },
  header: ({ column }) => <SortableHeader label="Status" column={column} />,
  cell: ({ row }) => {
    const status = row.getValue("status") as Member["status"];
    const isActive = status === "active";
    return <Badge variant={isActive ? "secondary" : "outline"}>{status}</Badge>;
  },
  filterFn: (row, _columnId, filterValue: string) => {
    if (filterValue === "all") return true;
    return row.original.status === filterValue;
  },
};

function buildActionsColumn(currentUserId: Id<"users">): ColumnDef<Member, unknown> {
  return {
    id: "actions",
    meta: { className: "w-12", label: "Actions" },
    enableHiding: false,
    enableSorting: false,
    cell: ({ row }) => <ActionsCell member={row.original} currentUserId={currentUserId} />,
  };
}

const roleOptions = [
  { value: "all", label: "All roles" },
  { value: "owner", label: "Owner" },
  { value: "member", label: "Member" },
] as const;

type RoleFilterValue = (typeof roleOptions)[number]["value"];

const roleLabels: Record<RoleFilterValue, string> = Object.fromEntries(
  roleOptions.map((option) => [option.value, option.label]),
) as Record<RoleFilterValue, string>;

const statusOptions = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "pending", label: "Pending" },
  { value: "inactive", label: "Inactive" },
] as const;

type StatusFilterValue = (typeof statusOptions)[number]["value"];

const statusLabels: Record<StatusFilterValue, string> = Object.fromEntries(
  statusOptions.map((option) => [option.value, option.label]),
) as Record<StatusFilterValue, string>;

export function MembersDataTable({
  members,
  currentUserId,
  isOwner,
}: {
  members: Member[];
  currentUserId: Id<"users">;
  isOwner: boolean;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const columns = useMemo(
    () =>
      isOwner
        ? [memberColumn, roleColumn, statusColumn, buildActionsColumn(currentUserId)]
        : [memberColumn, roleColumn, statusColumn],
    [currentUserId, isOwner],
  );

  const table = useReactTable({
    data: members,
    columns,
    state: {
      sorting,
      globalFilter,
      columnVisibility,
      columnFilters,
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: (row, _columnId, filterValue: string) => {
      const search = filterValue.toLowerCase();
      const name = getMemberDisplayName(row.original).toLowerCase();
      const email = row.original.user?.email?.toLowerCase() ?? "";
      return name.includes(search) || email.includes(search);
    },
    getRowId: (row) => row._id,
  });

  const activeRole = getColumnFilterValue(columnFilters, "role", "all" as RoleFilterValue);
  const activeStatus = getColumnFilterValue(columnFilters, "status", "all" as StatusFilterValue);
  const filteredCount = table.getFilteredRowModel().rows.length;

  return (
    <Stack gap={4}>
      <Row gap={2} className="flex-wrap">
        <Input
          placeholder="Search by name or email…"
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
          className="max-w-xs"
        />
        <ColumnRadioFilter
          menuLabel="Role"
          value={activeRole}
          options={roleOptions}
          labels={roleLabels}
          onChange={(value) =>
            table.getColumn("role")?.setFilterValue(value === "all" ? undefined : value)
          }
        />
        <ColumnRadioFilter
          menuLabel="Status"
          value={activeStatus}
          options={statusOptions}
          labels={statusLabels}
          onChange={(value) =>
            table.getColumn("status")?.setFilterValue(value === "all" ? undefined : value)
          }
        />
        <div className="ml-auto">
          <ColumnVisibilityToggle table={table} />
        </div>
      </Row>

      <DataTable table={table} />

      <FilteredCount filteredCount={filteredCount} totalCount={members.length} noun="member(s)" />
    </Stack>
  );
}

import { withAuditOperation } from "@/lib/audit-operation";
import { fetchAccessCsv } from "@/features/access/access-csv";
import { Text } from "@/components/text";
import { PencilIcon, UserMinusIcon, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useConvex } from "convex/react";
import { toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  type ColumnDef,
  type ColumnVisibilityState,
  type SortingState,
  type Updater,
  functionalUpdate,
  useTable,
} from "@tanstack/react-table";
import { dataTableFeatures, type DataTableFeatures } from "@/components/ui/data-table";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { Row, Stack } from "@/components/layout";
import { EntityAvatar } from "@/components/entity-avatar";
import { describeFilteredListCount, describeListCount } from "@/lib/describe-list-count";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { RowActionsMenu } from "@/components/row-actions-menu";
import type { RowAction } from "@/components/row-actions";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";
import { downloadCsv } from "@/lib/csv";
import { membershipRoleLabel, type MembershipRole } from "@/shared/permissions";
import {
  activeRole,
  personName,
  type AccessRoleChoice,
  type PeopleList,
  type Person,
} from "@/features/access/access-types";
import { EditAccessDialog } from "@/features/access/edit-access-dialog";
import { RevokeAccessDialog } from "@/features/access/revoke-access-dialog";

type AccessFilter = "all" | AccessRoleChoice;

const ACCESS_FILTER_OPTIONS = [
  { value: "all", label: "All roles" },
  { value: "admin", label: "Admin" },
  { value: "helper", label: "Helper" },
  { value: "none", label: "No access" },
] as const;

const ACCESS_FILTER_LABELS: Record<AccessFilter, string> = {
  all: "All roles",
  admin: "Admin",
  helper: "Helper",
  none: "No access",
};

const ROLE_SORT_RANK: Record<AccessRoleChoice, number> = {
  admin: 0,
  helper: 1,
  none: 2,
};

const PEOPLE_NOUN = { singular: "person", plural: "people" };

function roleBadgeVariant(role: MembershipRole | null): BadgeProps["variant"] {
  if (role === "admin") return "info";

  if (role === "helper") return "secondary";

  return "outline";
}

function comparePeople(a: Person, b: Person, sortId: string, desc: boolean): number {
  let result = 0;

  if (sortId === "name") {
    result = personName(a).localeCompare(personName(b), undefined, { sensitivity: "base" });
  } else if (sortId === "email") {
    result = a.user.email.localeCompare(b.user.email, undefined, { sensitivity: "base" });
  } else if (sortId === "role") {
    const rankA = ROLE_SORT_RANK[activeRole(a) ?? "none"];
    const rankB = ROLE_SORT_RANK[activeRole(b) ?? "none"];

    result = rankA - rankB;
  }

  return desc ? -result : result;
}

function NameCell({ person, isCurrentUser }: { person: Person; isCurrentUser: boolean }) {
  const name = personName(person);

  return (
    <Row gap={2}>
      <EntityAvatar
        size={28}
        seed={person.user.email}
        name={name}
        src={person.user.profilePictureUrl}
      />
      <span className="font-medium">{name}</span>
      {isCurrentUser ? (
        <Text variant="caption" as="span">
          You
        </Text>
      ) : null}
    </Row>
  );
}

function ActionsCell({ person, isCurrentUser }: { person: Person; isCurrentUser: boolean }) {
  const [editOpen, setEditOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const role = activeRole(person);

  const actions: RowAction[] = [
    { label: "Edit", icon: PencilIcon, onClick: () => setEditOpen(true) },
  ];

  if (role && person.membership) {
    actions.push({
      label: "Revoke access",
      icon: UserMinusIcon,
      destructive: true,
      onClick: () => setRevokeOpen(true),
    });
  }

  return (
    <div className="flex justify-end">
      <RowActionsMenu actions={actions} />
      <EditAccessDialog
        person={person}
        isCurrentUser={isCurrentUser}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      {role && person.membership ? (
        <RevokeAccessDialog
          membershipId={person.membership._id}
          name={personName(person)}
          role={role}
          open={revokeOpen}
          onOpenChange={setRevokeOpen}
        />
      ) : null}
    </div>
  );
}

function accessColumns(currentUserId: string): ColumnDef<DataTableFeatures, Person>[] {
  return [
    {
      id: "name",
      meta: { label: "Name" },
      enableHiding: false,
      header: ({ column }) => <SortableHeader label="Name" column={column} />,
      cell: ({ row }) => (
        <NameCell person={row.original} isCurrentUser={row.original.user._id === currentUserId} />
      ),
    },
    {
      id: "email",
      meta: { label: "Email" },
      header: ({ column }) => <SortableHeader label="Email" column={column} />,
      cell: ({ row }) => <span className="text-muted-foreground">{row.original.user.email}</span>,
    },
    {
      id: "role",
      meta: { label: "Role" },
      header: ({ column }) => <SortableHeader label="Role" column={column} />,
      cell: ({ row }) => {
        const role = activeRole(row.original);

        return (
          <Badge variant={roleBadgeVariant(role)}>
            {role ? membershipRoleLabel(role) : "No access"}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      meta: { className: "w-12" },
      enableHiding: false,
      enableSorting: false,
      cell: ({ row }) => (
        <ActionsCell
          person={row.original}
          isCurrentUser={row.original.user._id === currentUserId}
        />
      ),
    },
  ];
}

export function AccessTable({ list, currentUserId }: { list: PeopleList; currentUserId: string }) {
  const [search, setSearch] = useState("");
  const [accessFilter, setAccessFilter] = useState<AccessFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [exporting, setExporting] = useState(false);
  const convex = useConvex();
  const people = list.rows;

  const filteredAndSorted = useMemo(() => {
    const query = search.trim().toLowerCase();

    const matches = people.filter((person) => {
      const role = activeRole(person);

      const matchesAccess =
        accessFilter === "all" || (accessFilter === "none" ? role === null : role === accessFilter);

      const matchesSearch =
        personName(person).toLowerCase().includes(query) ||
        person.user.email.toLowerCase().includes(query);

      return matchesAccess && matchesSearch;
    });

    const activeSort = sorting[0];

    if (!activeSort) return matches;

    return matches.toSorted((a, b) => comparePeople(a, b, activeSort.id, activeSort.desc));
  }, [people, search, accessFilter, sorting]);

  const pageCount = Math.max(1, Math.ceil(filteredAndSorted.length / TABLE_PAGE_SIZE));
  const currentPage = Math.min(pageIndex, pageCount - 1);

  if (pageIndex !== currentPage) setPageIndex(currentPage);

  function changeSorting(updater: Updater<SortingState>) {
    setSorting((prev) => functionalUpdate(updater, prev));
    setPageIndex(0);
  }

  async function exportPeople() {
    setExporting(true);

    try {
      const csv = await withAuditOperation(
        convex,
        async (exportId) =>
          await fetchAccessCsv((paginationOpts) =>
            convex.mutation(api.memberships.exportPage, { paginationOpts, exportId }),
          ),
      );

      downloadCsv(csv, "access.csv");
    } catch (err) {
      toastError(err, "Could not export people");
    } finally {
      setExporting(false);
    }
  }

  const columns = useMemo(() => accessColumns(currentUserId), [currentUserId]);

  const pageRows = useMemo(
    () =>
      filteredAndSorted.slice(currentPage * TABLE_PAGE_SIZE, (currentPage + 1) * TABLE_PAGE_SIZE),
    [filteredAndSorted, currentPage],
  );

  const table = useTable({
    features: dataTableFeatures,
    data: pageRows,
    state: { sorting, columnVisibility },
    onSortingChange: changeSorting,
    onColumnVisibilityChange: setColumnVisibility,
    columns,
    manualSorting: true,
    manualFiltering: true,
    getRowId: (person) => person.user._id,
  });

  const isFiltering = search.trim().length > 0 || accessFilter !== "all";

  return (
    <Stack gap={4}>
      <Text variant="muted">{describeListCount(list, PEOPLE_NOUN)}</Text>
      <DataTablePage
        table={table}
        toolbar={
          <>
            <Input
              size="sm"
              placeholder="Search by name or email…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPageIndex(0);
              }}
              className="max-w-xs"
            />
            <ColumnRadioFilter
              menuLabel="Role"
              value={accessFilter}
              options={ACCESS_FILTER_OPTIONS}
              labels={ACCESS_FILTER_LABELS}
              onChange={(value) => {
                setAccessFilter(value);
                setPageIndex(0);
              }}
            />
            <div className="ml-auto flex flex-wrap gap-2">
              <CsvExportButton onClick={() => void exportPeople()} exporting={exporting} />
              <ColumnVisibilityToggle table={table} />
            </div>
          </>
        }
        emptyState={
          <DataTableEmptyState
            icon={UsersIcon}
            isEmpty={people.length === 0}
            emptyTitle="No one has signed in yet"
            emptyDescription="People appear here once they sign in with their organisation account."
            noMatchTitle="No matching people"
            noMatchDescription="Try adjusting your search or role filter."
          />
        }
        footer={
          <Stack gap={4}>
            {isFiltering ? (
              <Text variant="muted">
                {describeFilteredListCount(list, filteredAndSorted.length, PEOPLE_NOUN)}
              </Text>
            ) : null}
            <DataTablePagination
              pageNumber={currentPage + 1}
              pageCount={pageCount}
              canPrevious={currentPage > 0}
              canNext={currentPage + 1 < pageCount}
              onPrevious={() => setPageIndex(currentPage - 1)}
              onNext={() => setPageIndex(currentPage + 1)}
            />
          </Stack>
        }
      />
    </Stack>
  );
}

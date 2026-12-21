import { Result } from "effect";
import { fetchAccessCsv } from "@/features/access/access-csv";
import { runClientEffect } from "@/lib/run-client-effect";
import { Text } from "@/components/text";
import { PencilIcon, UserMinusIcon, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useConvex } from "convex/react";
import { toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import type { BadgeProps } from "@/components/ui/badge";
import { functionalUpdate, useTable } from "@tanstack/react-table";
import type { ColumnDef, SortingState, Updater } from "@tanstack/react-table";
import { dataTableFeatures } from "@/components/ui/data-table";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { DataTableEmptyState } from "@/components/data-table/data-table-empty-state";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { Row } from "@/components/layout";
import { EntityAvatar } from "@/components/entity-avatar";
import { personAvatarSeed } from "@/lib/avatar-fallback";
import { DataTableFooter } from "@/components/data-table/data-table-footer";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { CopyTextButton } from "@/components/copy-text-button";
import { SortableHeader } from "@/components/data-table/sortable-header";
import { RowActionsMenu } from "@/components/row-actions-menu";
import type { RowAction } from "@/components/row-actions";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";
import { downloadCsv } from "@/lib/csv";
import { membershipRoleLabel } from "@/shared/permissions";
import type { MembershipRole } from "@/shared/permissions";
import { activeRole, personName } from "@/features/access/access-types";
import type { AccessRoleChoice, PeopleList, Person } from "@/features/access/access-types";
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
        seed={personAvatarSeed(person.user)}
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
      cell: ({ row }) => (
        <CopyTextButton masked subject="email address" value={row.original.user.email} />
      ),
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

/** Renders search, role filtering, sorting, and paging over the supplied capped people list, with CSV export that fetches every Access page. */
export function AccessTable({ list, currentUserId }: { list: PeopleList; currentUserId: string }) {
  const [search, setSearch] = useState("");
  const [accessFilter, setAccessFilter] = useState<AccessFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageIndex, setPageIndex] = useState(0);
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
      const exported = await runClientEffect(
        fetchAccessCsv((paginationOpts) =>
          convex.query(api.memberships.exportPage, { paginationOpts }),
        ),
      );

      if (Result.isFailure(exported)) toastError(exported.failure.cause, "Could not export people");
      else downloadCsv(exported.success, "access.csv");
    } catch (cause) {
      toastError(cause, "Could not export people");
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
    state: { sorting },
    onSortingChange: changeSorting,
    columns,
    manualSorting: true,
    manualFiltering: true,
    getRowId: (person) => person.user._id,
  });

  return (
    <DataTablePage
      table={table}
      toolbar={{
        search: {
          label: "Search people",
          value: search,
          onChange: (value) => {
            setSearch(value);
            setPageIndex(0);
          },
        },
        filters: (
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
        ),
        exportAction: { onClick: () => void exportPeople(), exporting },
      }}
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
        <DataTableFooter
          count={{
            rowsShown: pageRows.length,
            rowsMatched: filteredAndSorted.length,
            rowsTotal: list.total,
            cappedRows: list.truncated ? list.rows.length : undefined,
            noun: PEOPLE_NOUN,
          }}
          page={{
            pageNumber: currentPage + 1,
            pageCount,
            canPrevious: currentPage > 0,
            canNext: currentPage + 1 < pageCount,
            onPrevious: () => setPageIndex(currentPage - 1),
            onNext: () => setPageIndex(currentPage + 1),
          }}
        />
      }
    />
  );
}

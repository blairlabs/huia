import { fetchAccessCsv } from "@/features/access/access-csv";
import { Text } from "@/components/text";
import { ChevronDownIcon, SearchIcon, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { type ColumnDef, type ColumnVisibilityState, useTable } from "@tanstack/react-table";
import { dataTableFeatures, type DataTableFeatures } from "@/components/ui/data-table";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { Row, Stack } from "@/components/layout";
import { EntityAvatar } from "@/components/entity-avatar";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { describeFilteredListCount, describeListCount } from "@/lib/describe-list-count";
import { EmptyState } from "@/components/empty-state";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { ColumnVisibilityToggle } from "@/components/data-table/column-visibility-toggle";
import { CsvExportButton } from "@/components/data-table/csv-export-button";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";
import { downloadCsv } from "@/lib/csv";
import { membershipRoleLabel, type MembershipRole } from "@/shared/permissions";

type PeopleList = FunctionReturnType<typeof api.memberships.listPeople>;

type Person = PeopleList["rows"][number];

type AccessFilter = "all" | MembershipRole | "none";

const ACCESS_FILTER_OPTIONS = [
  { value: "all", label: "All access" },
  { value: "admin", label: "Admin" },
  { value: "helper", label: "Helper" },
  { value: "none", label: "No access" },
] as const;

const ACCESS_FILTER_LABELS: Record<AccessFilter, string> = {
  all: "All access",
  admin: "Admin",
  helper: "Helper",
  none: "No access",
};

const PEOPLE_NOUN = { singular: "person", plural: "people" };

function personName(person: Person): string {
  return person.user.name || person.user.email;
}

function activeRole(person: Person): MembershipRole | null {
  return person.membership?.status === "active" ? person.membership.role : null;
}

function PersonCell({ person }: { person: Person }) {
  return (
    <Row gap={2}>
      <EntityAvatar
        size={28}
        seed={person.user.email}
        name={personName(person)}
        src={person.user.profilePictureUrl}
      />
      <Stack gap={0}>
        <span className="text-sm font-medium">{personName(person)}</span>
        <Text variant="caption" as="span">
          {person.user.email}
        </Text>
      </Stack>
    </Row>
  );
}

function GrantMenu({ userId }: { userId: Id<"users"> }) {
  const grant = useMutation(api.memberships.grant);
  const [pending, setPending] = useState(false);

  async function grantRole(role: MembershipRole) {
    setPending(true);

    try {
      await grant({ userId, role });
      toast.success(`${membershipRoleLabel(role)} access granted`);
    } catch (err) {
      toastError(err, "Could not grant access");
    } finally {
      setPending(false);
    }
  }

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button size="sm" disabled={pending}>
            {pending ? "Granting…" : "Grant access"}
            <ChevronDownIcon />
          </Button>
        }
      />
      <MenuPopup align="end" className="w-max min-w-44">
        <MenuItem onClick={() => void grantRole("helper")}>Helper</MenuItem>
        <MenuItem onClick={() => void grantRole("admin")}>Admin</MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function RoleSwitchButton({
  userId,
  currentRole,
}: {
  userId: Id<"users">;
  currentRole: MembershipRole;
}) {
  const grant = useMutation(api.memberships.grant);
  const [pending, setPending] = useState(false);
  const nextRole: MembershipRole = currentRole === "admin" ? "helper" : "admin";
  const nextLabel = membershipRoleLabel(nextRole);

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);

        try {
          await grant({ userId, role: nextRole });
          toast.success(`Role updated to ${nextLabel}`);
        } catch (err) {
          toastError(err, "Could not update role");
        } finally {
          setPending(false);
        }
      }}
    >
      {pending ? "Updating…" : `Make ${nextLabel.toLowerCase()}`}
    </Button>
  );
}

function RevokeButton({
  membershipId,
  name,
  role,
}: {
  membershipId: Id<"memberships">;
  name: string;
  role: MembershipRole;
}) {
  const revoke = useMutation(api.memberships.revoke);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Revoke
      </Button>
      <ActionConfirmationDialog
        title="Revoke access?"
        description={
          <>
            {name} will lose {membershipRoleLabel(role).toLowerCase()} access to the organisation.
            Their earlier check-ins stay attributed to them, and an admin can grant access again
            later.
          </>
        }
        confirmLabel="Revoke access"
        confirmVariant="destructive"
        pendingLabel="Revoking…"
        errorLabel="Could not revoke access"
        open={open}
        onOpenChange={setOpen}
        onConfirm={async () => {
          await revoke({ membershipId });
        }}
      />
    </>
  );
}

function accessColumns(currentUserId: string): ColumnDef<DataTableFeatures, Person>[] {
  return [
    {
      id: "person",
      header: "Person",
      meta: { label: "Person" },
      enableHiding: false,
      cell: ({ row }) => <PersonCell person={row.original} />,
    },
    {
      id: "access",
      header: "Access",
      meta: { label: "Access" },
      cell: ({ row }) => {
        const person = row.original;
        const role = activeRole(person);

        return (
          <Row gap={2}>
            <Badge variant={role ? "secondary" : "outline"}>
              {role ? membershipRoleLabel(role) : "No access"}
            </Badge>
            {person.user._id === currentUserId ? (
              <Text variant="caption" as="span">
                You
              </Text>
            ) : null}
          </Row>
        );
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableHiding: false,
      meta: { className: "text-right" },
      cell: ({ row }) => {
        const person = row.original;
        const role = activeRole(person);

        return (
          <Row gap={2} className="justify-end">
            {role && person.membership ? (
              <>
                <RoleSwitchButton userId={person.user._id} currentRole={role} />
                <RevokeButton
                  membershipId={person.membership._id}
                  name={personName(person)}
                  role={role}
                />
              </>
            ) : (
              <GrantMenu userId={person.user._id} />
            )}
          </Row>
        );
      },
    },
  ];
}

export function AccessTable({ list, currentUserId }: { list: PeopleList; currentUserId: string }) {
  const [search, setSearch] = useState("");
  const [accessFilter, setAccessFilter] = useState<AccessFilter>("all");
  const [pageIndex, setPageIndex] = useState(0);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [exporting, setExporting] = useState(false);
  const convex = useConvex();
  const people = list.rows;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    return people.filter((person) => {
      const role = activeRole(person);

      const matchesAccess =
        accessFilter === "all" || (accessFilter === "none" ? role === null : role === accessFilter);

      const matchesSearch =
        personName(person).toLowerCase().includes(query) ||
        person.user.email.toLowerCase().includes(query);

      return matchesAccess && matchesSearch;
    });
  }, [people, search, accessFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / TABLE_PAGE_SIZE));
  const currentPage = Math.min(pageIndex, pageCount - 1);

  if (pageIndex !== currentPage) setPageIndex(currentPage);

  async function exportPeople() {
    setExporting(true);

    try {
      const csv = await fetchAccessCsv((paginationOpts) =>
        convex.query(api.memberships.exportPage, { paginationOpts }),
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
    () => filtered.slice(currentPage * TABLE_PAGE_SIZE, (currentPage + 1) * TABLE_PAGE_SIZE),
    [filtered, currentPage],
  );

  const table = useTable({
    features: dataTableFeatures,
    data: pageRows,
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
    columns,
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
              menuLabel="Access status"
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
          <EmptyState
            className="whitespace-normal"
            icon={people.length === 0 ? UsersIcon : SearchIcon}
            title={people.length === 0 ? "No one has signed in yet" : "No matches"}
            description={
              people.length === 0
                ? "People appear here once they sign in with their organisation account."
                : "Try a different name, email or access filter."
            }
          />
        }
        footer={
          <Stack gap={4}>
            {isFiltering ? (
              <Text variant="muted">
                {describeFilteredListCount(list, filtered.length, PEOPLE_NOUN)}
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

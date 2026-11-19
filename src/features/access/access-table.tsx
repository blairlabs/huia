import { fetchAccessCsv } from "@/features/access/access-csv";
import { Text } from "@/components/text";
import { SearchIcon, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { Menu, MenuTrigger, MenuPopup, MenuRadioGroup, MenuRadioItem } from "@/components/ui/menu";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";
import { downloadCsv } from "@/lib/csv";

type PeopleList = FunctionReturnType<typeof api.memberships.listPeople>;

type Person = PeopleList["rows"][number];

const ACCESS_FILTER_LABELS = { all: "All access", admin: "Admin", none: "No access" };

const PEOPLE_NOUN = { singular: "person", plural: "people" };

function personName(person: Person): string {
  return person.user.name || person.user.email;
}

function isAdmin(person: Person): boolean {
  return person.membership?.status === "active";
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

function GrantButton({ userId }: { userId: Id<"users"> }) {
  const grant = useMutation(api.memberships.grant);
  const [pending, setPending] = useState(false);

  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);

        try {
          await grant({ userId });
          toast.success("Access granted");
        } catch (err) {
          toastError(err, "Could not grant access");
        } finally {
          setPending(false);
        }
      }}
    >
      {pending ? "Granting…" : "Grant access"}
    </Button>
  );
}

function RevokeButton({ membershipId, name }: { membershipId: Id<"memberships">; name: string }) {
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
            {name} will no longer be able to manage the organisation. Their earlier check-ins stay
            attributed to them, and an admin can grant access again later.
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
        const admin = isAdmin(person);

        return (
          <Row gap={2}>
            <Badge variant={admin ? "secondary" : "outline"}>{admin ? "Admin" : "No access"}</Badge>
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

        return (
          <div className="flex justify-end">
            {isAdmin(person) && person.membership ? (
              <RevokeButton membershipId={person.membership._id} name={personName(person)} />
            ) : (
              <GrantButton userId={person.user._id} />
            )}
          </div>
        );
      },
    },
  ];
}

export function AccessTable({ list, currentUserId }: { list: PeopleList; currentUserId: string }) {
  const [search, setSearch] = useState("");
  const [accessFilter, setAccessFilter] = useState<keyof typeof ACCESS_FILTER_LABELS>("all");
  const [pageIndex, setPageIndex] = useState(0);
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [exporting, setExporting] = useState(false);
  const convex = useConvex();
  const people = list.rows;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    return people.filter((person) => {
      const matchesAccess =
        accessFilter === "all" || isAdmin(person) === (accessFilter === "admin");

      const matchesSearch =
        personName(person).toLowerCase().includes(query) ||
        person.user.email.toLowerCase().includes(query);

      return matchesAccess && matchesSearch;
    });
  }, [people, search, accessFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / TABLE_PAGE_SIZE));
  const currentPage = Math.min(pageIndex, pageCount - 1);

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

  const table = useTable({
    features: dataTableFeatures,
    data: filtered.slice(currentPage * TABLE_PAGE_SIZE, (currentPage + 1) * TABLE_PAGE_SIZE),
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
            <Menu>
              <MenuTrigger render={<Button variant="outline" size="sm" />}>
                {ACCESS_FILTER_LABELS[accessFilter]}
              </MenuTrigger>
              <MenuPopup>
                <MenuRadioGroup
                  value={accessFilter}
                  onValueChange={(value: string) => {
                    if (value !== "all" && value !== "admin" && value !== "none") return;

                    setAccessFilter(value);
                    setPageIndex(0);
                  }}
                >
                  <MenuRadioItem value="all">All access</MenuRadioItem>
                  <MenuRadioItem value="admin">Admin</MenuRadioItem>
                  <MenuRadioItem value="none">No access</MenuRadioItem>
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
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

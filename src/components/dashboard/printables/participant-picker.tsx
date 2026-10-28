import { useMemo, useState } from "react";
import { type RowSelectionState, type SortingState, useTable } from "@tanstack/react-table";
import type { Id } from "@/convex/_generated/dataModel";
import { asId } from "@/lib/ids";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { FilteredCount } from "@/components/dashboard/data-table/filtered-count";
import {
  emailColumn,
  nameColumn,
  participantGlobalFilterFnFor,
  participantTableOptions,
} from "@/components/dashboard/data-table/participant-columns";
import { selectionColumn } from "@/components/dashboard/data-table/selection-column";

type Participant = {
  _id: Id<"registrations">;
  attendeeName: string;
  attendeeEmail: string;
};

function isUpdater<T>(value: T | ((current: T) => T)): value is (current: T) => T {
  return typeof value === "function";
}

export function ParticipantPicker({
  registrations,
  selected,
  onChange,
}: {
  registrations: Participant[];
  selected: Set<Id<"registrations">>;
  onChange: (next: Set<Id<"registrations">>) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");

  const rowSelection = useMemo<RowSelectionState>(
    () => Object.fromEntries([...selected].map((id) => [id, true])),
    [selected],
  );

  const columns = useMemo(
    () => [selectionColumn<Participant>(), nameColumn<Participant>(), emailColumn<Participant>()],
    [],
  );

  const table = useTable({
    data: registrations,
    columns,
    state: { sorting, globalFilter, rowSelection },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onRowSelectionChange: (updater) => {
      const next = isUpdater(updater) ? updater(rowSelection) : updater;
      onChange(
        new Set(
          Object.keys(next)
            .filter((id) => next[id])
            .map((id) => asId<"registrations">(id)),
        ),
      );
    },
    ...participantTableOptions,
    globalFilterFn: participantGlobalFilterFnFor<Participant>(),
    getRowId: (row) => row._id,
  });

  const filteredCount = table.getFilteredRowModel().rows.length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Participants</CardTitle>
      </CardHeader>
      <CardContent>
        {registrations.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No participants yet</EmptyTitle>
              <EmptyDescription>
                Once people register they&rsquo;ll appear here to print badges.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Stack gap={4}>
            <Row gap={2} className="flex-wrap">
              <Input
                aria-label="Search participants"
                placeholder="Search by name or email…"
                value={globalFilter}
                onChange={(e) => setGlobalFilter(e.target.value)}
                className="max-w-xs"
              />
              <Text variant="muted" className="ml-auto self-center tabular-nums">
                {selected.size} selected
              </Text>
            </Row>

            <DataTable
              table={table}
              emptyState={
                <Empty className="py-8">
                  <EmptyHeader>
                    <EmptyTitle>No matches</EmptyTitle>
                    <EmptyDescription>No participants match your search.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              }
            />

            <FilteredCount
              filteredCount={filteredCount}
              totalCount={registrations.length}
              noun="participant(s)"
            />
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

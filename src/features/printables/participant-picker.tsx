import { SearchIcon, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { type RowSelectionState, type SortingState, useTable } from "@tanstack/react-table";
import type { Id } from "@/convex/_generated/dataModel";
import { asId } from "@/lib/ids";
import { Card, CardPanel, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/ui/data-table";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { FilteredCount } from "@/components/data-table/filtered-count";
import {
  emailColumn,
  nameColumn,
  participantGlobalFilterFnFor,
  participantTableOptions,
} from "@/features/participants/participant-columns";
import { selectionColumn } from "@/components/data-table/selection-column";
import { EmptyState } from "@/components/empty-state";
import type { Registration } from "@/features/participants/participant-types";

type Participant = Pick<Registration, "_id" | "attendeeName" | "attendeeEmail">;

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
      <CardPanel>
        {registrations.length === 0 ? (
          <EmptyState
            bordered
            icon={UsersIcon}
            title="No participants yet"
            description="Once people register they’ll appear here to print badges."
          />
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
                <EmptyState
                  icon={SearchIcon}
                  title="No matches"
                  description="No participants match your search."
                />
              }
            />

            <FilteredCount
              filteredCount={filteredCount}
              totalCount={registrations.length}
              noun="participant(s)"
            />
          </Stack>
        )}
      </CardPanel>
    </Card>
  );
}

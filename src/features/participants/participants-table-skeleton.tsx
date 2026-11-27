import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/layout";
import { PageHeadingSkeleton } from "@/components/skeletons/skeleton-parts";
import { DataTableSkeleton, SelectCellSkeleton } from "@/components/skeletons/table-skeleton";

function ParticipantNameCell() {
  return <LineSkeleton className="text-sm font-medium w-32" />;
}

function ParticipantEmailCell() {
  return <LineSkeleton className="text-sm text-muted-foreground w-48" />;
}

function ParticipantFieldCell() {
  return <LineSkeleton className="text-sm w-32" />;
}

function ParticipantTicketCell() {
  return <Skeleton className="h-5 w-14 rounded-4xl" />;
}

function ParticipantCheckInCell() {
  return <Skeleton className="h-5 w-16 rounded-4xl" />;
}

function ParticipantActionsCellSkeleton() {
  return <Skeleton className="ms-auto size-7 rounded-lg" />;
}

export function ParticipantsTableSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <Stack gap={6}>
      <PageHeadingSkeleton title={{ base: 1, sm: 1 }} description={{ base: 1, sm: 1 }} />
      <DataTableSkeleton
        rows={rows}
        filters={2}
        actions={3}
        columns={[
          {
            id: "select",
            className: "w-10",
            header: <SelectCellSkeleton />,
            cell: <SelectCellSkeleton />,
          },
          { id: "name", header: "Name", cell: ParticipantNameCell },
          { id: "email", header: "Email", cell: ParticipantEmailCell },
          { id: "registered", header: "Registered", cell: ParticipantFieldCell },
          {
            id: "field",
            header: <LineSkeleton className="w-16 text-sm font-medium" />,
            cell: ParticipantFieldCell,
          },
          { id: "ticket", header: "Ticket", cell: ParticipantTicketCell },
          { id: "check-in", header: "Check-in", cell: ParticipantCheckInCell },
          {
            id: "actions",
            className: "w-12",
            cell: ParticipantActionsCellSkeleton,
          },
        ]}
      />
    </Stack>
  );
}

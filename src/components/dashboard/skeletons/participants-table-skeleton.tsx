import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/primitives";
import { TableSkeleton } from "./table-skeleton";

function ParticipantActionsCellSkeleton() {
  return (
    <Row gap={1} className="justify-end">
      <Skeleton className="size-7 rounded-lg" />
      <Skeleton className="size-7 rounded-lg" />
    </Row>
  );
}

export function ParticipantsTableSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-5 w-28" />
      </Stack>

      <TableSkeleton
        columns={[
          { id: "name", header: "h-5 w-12", cell: "h-5 w-32" },
          { id: "email", header: "h-5 w-12", cell: "h-5 w-48" },
          { id: "status", header: "h-5 w-14", cell: "h-5 w-20 rounded-4xl" },
          { id: "checked-in", header: "h-5 w-16", cell: "h-5 w-16 rounded-4xl" },
          {
            id: "actions",
            className: "w-24",
            cell: ParticipantActionsCellSkeleton,
          },
        ]}
      />
    </Stack>
  );
}

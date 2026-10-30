import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { TableSkeleton } from "@/components/skeletons/table-skeleton";

function ParticipantActionsCellSkeleton() {
  return (
    <Row gap={1} className="justify-end">
      <Skeleton className="size-7 rounded-lg" />
      <Skeleton className="size-7 rounded-lg" />
    </Row>
  );
}

function ParticipantNameCell() {
  return <LineSkeleton className="text-sm font-medium w-32" />;
}

function ParticipantEmailCell() {
  return <LineSkeleton className="text-sm text-muted-foreground w-48" />;
}

function ParticipantCheckedInCell() {
  return <Skeleton className="h-5 w-16 rounded-4xl" />;
}

function ParticipantBadgeReprintCell() {
  return <LineSkeleton className="text-sm w-28" />;
}

export function ParticipantsTableSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-40" />
        <LineSkeleton className="text-sm text-muted-foreground w-28" />
      </Stack>

      <Stack gap={4}>
        <Row gap={2}>
          <Skeleton className="h-8 w-64 rounded-lg" />
          <Skeleton className="h-7 w-20 rounded-lg" />
          <div className="ml-auto">
            <Skeleton className="h-7 w-24 rounded-lg" />
          </div>
        </Row>

        <TableSkeleton
          framed
          columns={[
            {
              id: "name",
              header: <LineSkeleton className="text-sm font-medium w-12" />,
              cell: ParticipantNameCell,
            },
            {
              id: "email",
              header: <LineSkeleton className="text-sm font-medium w-12" />,
              cell: ParticipantEmailCell,
            },
            {
              id: "checked-in",
              header: <LineSkeleton className="text-sm font-medium w-16" />,
              cell: ParticipantCheckedInCell,
            },
            {
              id: "badge-reprint",
              header: <LineSkeleton className="text-sm font-medium w-24" />,
              cell: ParticipantBadgeReprintCell,
            },
            {
              id: "actions",
              className: "w-12",
              cell: ParticipantActionsCellSkeleton,
            },
          ]}
        />
      </Stack>
    </Stack>
  );
}

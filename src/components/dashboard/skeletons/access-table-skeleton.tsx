import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { TableSkeleton } from "@/components/skeletons/table-skeleton";

function MemberCellSkeleton() {
  return (
    <Row gap={2}>
      <Skeleton className="size-7 rounded-full" />
      <Stack gap={0}>
        <LineSkeleton className="text-sm font-medium w-32" />
        <LineSkeleton className="text-sm text-muted-foreground w-44" />
      </Stack>
    </Row>
  );
}

function AccessBadgeCellSkeleton() {
  return <Skeleton className="h-5 w-20 rounded-4xl" />;
}

function AccessActionsCellSkeleton() {
  return (
    <Row gap={1} className="justify-end">
      <Skeleton className="h-7 w-20 rounded-lg" />
    </Row>
  );
}

export function AccessTableSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-28" />
        <LineSkeleton className="text-sm text-muted-foreground w-72" />
      </Stack>

      <Stack gap={4}>
        <Skeleton className="h-8 w-64 rounded-lg" />

        <TableSkeleton
          framed
          columns={[
            {
              id: "person",
              header: <LineSkeleton className="text-sm font-medium w-16" />,
              cell: MemberCellSkeleton,
            },
            {
              id: "access",
              header: <LineSkeleton className="text-sm font-medium w-14" />,
              cell: AccessBadgeCellSkeleton,
            },
            {
              id: "actions",
              className: "w-24",
              cell: AccessActionsCellSkeleton,
            },
          ]}
        />
      </Stack>
    </Stack>
  );
}

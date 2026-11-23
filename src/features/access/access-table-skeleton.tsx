import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { TableSkeleton } from "@/components/skeletons/table-skeleton";

function NameCellSkeleton() {
  return (
    <Row gap={2}>
      <Skeleton className="size-7 rounded-full" />
      <LineSkeleton className="text-sm font-medium w-32" />
    </Row>
  );
}

function EmailCellSkeleton() {
  return <LineSkeleton className="text-sm text-muted-foreground w-44" />;
}

function RoleBadgeCellSkeleton() {
  return <Skeleton className="h-5 w-16 rounded-sm" />;
}

function AccessActionsCellSkeleton() {
  return (
    <Row gap={1} className="justify-end">
      <Skeleton className="size-7 rounded-lg" />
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
              id: "name",
              header: <LineSkeleton className="text-sm font-medium w-14" />,
              cell: NameCellSkeleton,
            },
            {
              id: "email",
              header: <LineSkeleton className="text-sm font-medium w-14" />,
              cell: EmailCellSkeleton,
            },
            {
              id: "role",
              header: <LineSkeleton className="text-sm font-medium w-12" />,
              cell: RoleBadgeCellSkeleton,
            },
            {
              id: "actions",
              className: "w-12",
              cell: AccessActionsCellSkeleton,
            },
          ]}
        />
      </Stack>
    </Stack>
  );
}

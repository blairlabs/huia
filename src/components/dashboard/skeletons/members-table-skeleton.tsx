import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { TableSkeleton } from "./table-skeleton";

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

function RoleBadgeCell() {
  return <Skeleton className="h-5 w-14 rounded-4xl" />;
}

function MemberActionsCell() {
  return <Skeleton className="h-8 w-24 rounded-lg" />;
}

export function MembersTableSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <LineSkeleton className="text-2xl font-semibold tracking-tight w-36" />
          <LineSkeleton className="text-sm text-muted-foreground w-64" />
        </Stack>
        {showAction ? <Skeleton className="h-8 w-28 rounded-lg" /> : null}
      </Row>

      <TableSkeleton
        columns={[
          {
            id: "member",
            header: <LineSkeleton className="text-sm font-medium w-16" />,
            cell: MemberCellSkeleton,
          },
          {
            id: "status",
            header: <LineSkeleton className="text-sm font-medium w-14" />,
            cell: RoleBadgeCell,
          },
          {
            id: "role",
            header: <LineSkeleton className="text-sm font-medium w-10" />,
            cell: MemberActionsCell,
            className: "w-40",
          },
          ...(showAction
            ? [
                {
                  id: "actions",
                  header: <LineSkeleton className="text-sm font-medium w-10" />,
                  cell: MemberActionsCell,
                  className: "w-28",
                },
              ]
            : []),
        ]}
      />
    </Stack>
  );
}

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

function RoleCellSkeleton() {
  return <LineSkeleton className="text-sm w-14" />;
}

function StatusBadgeCellSkeleton() {
  return <Skeleton className="h-5 w-16 rounded-4xl" />;
}

function MemberActionsCellSkeleton() {
  return (
    <Row gap={1} className="justify-end">
      <Skeleton className="size-7 rounded-lg" />
    </Row>
  );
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

      <Stack gap={4}>
        <Row gap={2} className="flex-wrap">
          <Skeleton className="h-8 w-64 rounded-lg" />
          <Skeleton className="h-7 w-24 rounded-lg" />
          <Skeleton className="h-7 w-28 rounded-lg" />
          <div className="ml-auto">
            <Skeleton className="h-7 w-24 rounded-lg" />
          </div>
        </Row>

        <TableSkeleton
          framed
          columns={[
            {
              id: "member",
              header: <LineSkeleton className="text-sm font-medium w-16" />,
              cell: MemberCellSkeleton,
            },
            {
              id: "role",
              header: <LineSkeleton className="text-sm font-medium w-10" />,
              cell: RoleCellSkeleton,
            },
            {
              id: "status",
              header: <LineSkeleton className="text-sm font-medium w-14" />,
              cell: StatusBadgeCellSkeleton,
            },
            ...(showAction
              ? [
                  {
                    id: "actions",
                    className: "w-12",
                    cell: MemberActionsCellSkeleton,
                  },
                ]
              : []),
          ]}
        />
      </Stack>
    </Stack>
  );
}

import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/primitives";
import { TableSkeleton } from "./table-skeleton";

function MemberCellSkeleton() {
  return (
    <Row gap={2}>
      <Skeleton className="size-7 rounded-full" />
      <Stack gap={0}>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-44" />
      </Stack>
    </Row>
  );
}

export function MembersTableSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-5 w-64" />
        </Stack>
        {showAction ? <Skeleton className="h-8 w-28" /> : null}
      </Row>

      <TableSkeleton
        columns={[
          {
            id: "member",
            header: "h-5 w-16",
            cell: MemberCellSkeleton,
          },
          { id: "role", header: "h-5 w-14", cell: "h-5 w-14 rounded-4xl" },
          {
            id: "actions",
            header: "h-5 w-10",
            cell: "h-8 w-24 rounded-lg",
            className: "w-40",
          },
        ]}
      />
    </Stack>
  );
}

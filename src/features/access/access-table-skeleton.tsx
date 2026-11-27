import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeadingSkeleton } from "@/components/skeletons/skeleton-parts";
import { DataTableSkeleton } from "@/components/skeletons/table-skeleton";

function AccessNameCellSkeleton() {
  return (
    <Row gap={2}>
      <Skeleton className="size-7 rounded-full" />
      <LineSkeleton className="text-sm font-medium w-32" />
    </Row>
  );
}

export function AccessTableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <Stack gap={6}>
      <PageHeadingSkeleton title={{ base: 1, sm: 1 }} description={{ base: 4, sm: 2 }} gap={1} />
      <Stack gap={4}>
        <LineSkeleton className="w-32 text-sm text-muted-foreground" />
        <DataTableSkeleton
          rows={rows}
          filters={1}
          actions={2}
          columns={[
            { id: "name", header: "Name", cell: AccessNameCellSkeleton },
            {
              id: "email",
              header: "Email",
              cell: <LineSkeleton className="text-sm text-muted-foreground w-44" />,
            },
            { id: "role", header: "Role", cell: <Skeleton className="h-5 w-16 rounded-sm" /> },
            {
              id: "actions",
              className: "w-12",
              cell: <Skeleton className="ms-auto size-7 rounded-lg" />,
            },
          ]}
        />
      </Stack>
    </Stack>
  );
}

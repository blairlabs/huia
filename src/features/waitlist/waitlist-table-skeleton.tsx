import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/layout";
import { PageHeadingSkeleton } from "@/components/skeletons/skeleton-parts";
import { DataTableSkeleton, SelectCellSkeleton } from "@/components/skeletons/table-skeleton";

export function WaitlistTableSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <Stack gap={6}>
      <PageHeadingSkeleton title={{ base: 1, sm: 1 }} description={{ base: 1, sm: 1 }} />
      <DataTableSkeleton
        rows={rows}
        filters={1}
        actions={3}
        columns={[
          {
            id: "select",
            className: "w-10",
            header: <SelectCellSkeleton />,
            cell: <SelectCellSkeleton />,
          },
          {
            id: "name",
            header: "Name",
            cell: <LineSkeleton className="text-sm font-medium w-32" />,
          },
          {
            id: "email",
            header: "Email",
            cell: <LineSkeleton className="text-sm text-muted-foreground w-48" />,
          },
          { id: "joined", header: "Joined", cell: <LineSkeleton className="text-sm w-32" /> },
          {
            id: "notified",
            header: "Notified",
            cell: <Skeleton className="h-5 w-16 rounded-4xl" />,
          },
          {
            id: "actions",
            className: "w-12",
            cell: <Skeleton className="ms-auto size-7 rounded-lg" />,
          },
        ]}
      />
    </Stack>
  );
}

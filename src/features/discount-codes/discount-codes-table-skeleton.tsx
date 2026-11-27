import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeadingSkeleton } from "@/components/skeletons/skeleton-parts";
import { TableSkeleton, SelectCellSkeleton } from "@/components/skeletons/table-skeleton";

export function DiscountCodesTableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Stack gap={6}>
      <PageHeadingSkeleton title={{ base: 1, sm: 1 }} description={{ base: 2, sm: 1 }} />
      <Stack gap={4}>
        <Row gap={2} className="flex-wrap">
          <LineSkeleton className="w-16 text-sm" />
          <Skeleton className="ms-auto h-9 w-28 rounded-lg sm:h-8" />
        </Row>
        <TableSkeleton
          framed
          rows={rows}
          columns={[
            {
              id: "select",
              className: "w-10",
              header: <SelectCellSkeleton />,
              cell: <SelectCellSkeleton />,
            },
            { id: "code", header: "Code", cell: <LineSkeleton className="text-sm w-24" /> },
            { id: "type", header: "Type", cell: <LineSkeleton className="text-sm w-16" /> },
            { id: "value", header: "Value", cell: <LineSkeleton className="text-sm w-16" /> },
            { id: "window", header: "Window", cell: <LineSkeleton className="text-sm w-32" /> },
            { id: "uses", header: "Uses left", cell: <LineSkeleton className="text-sm w-12" /> },
            { id: "active", header: "Active", cell: <Skeleton className="h-5 w-8 rounded-full" /> },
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

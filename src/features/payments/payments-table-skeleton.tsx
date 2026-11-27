import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/layout";
import { PageHeadingSkeleton } from "@/components/skeletons/skeleton-parts";
import { DataTableSkeleton, SelectCellSkeleton } from "@/components/skeletons/table-skeleton";

function PaymentParticipantCell() {
  return (
    <Stack gap={1}>
      <LineSkeleton className="text-sm font-medium w-32" />
      <LineSkeleton className="text-xs text-muted-foreground w-48" />
    </Stack>
  );
}

export function PaymentsTableSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <Stack gap={6}>
      <PageHeadingSkeleton title={{ base: 1, sm: 1 }} description={{ base: 1, sm: 1 }} />
      <DataTableSkeleton
        rows={rows}
        filters={1}
        actions={1}
        columns={[
          {
            id: "select",
            className: "w-10",
            header: <SelectCellSkeleton />,
            cell: <SelectCellSkeleton />,
          },
          { id: "participant", header: "Participant", cell: PaymentParticipantCell },
          { id: "status", header: "Status", cell: <Skeleton className="h-5 w-20 rounded-4xl" /> },
          { id: "started", header: "Started", cell: <LineSkeleton className="text-sm w-32" /> },
          {
            id: "amount",
            header: <span className="block text-right">Amount</span>,
            className: "text-right",
            cell: <LineSkeleton className="ms-auto text-sm tabular-nums w-16" />,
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

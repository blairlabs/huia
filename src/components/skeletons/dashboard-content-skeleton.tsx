import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { EventsTableSkeleton, StatGridSkeleton } from "@/components/skeletons/skeleton-parts";

export function DashboardContentSkeleton() {
  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
        <Skeleton className="h-9 sm:h-8 w-36 shrink-0 rounded-lg" />
      </Row>
      <StatGridSkeleton />
      <Stack gap={3}>
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-28" />
        <EventsTableSkeleton />
      </Stack>
    </Stack>
  );
}

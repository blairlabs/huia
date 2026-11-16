import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { EventsTableSkeleton } from "@/components/skeletons/skeleton-parts";

export function OverviewSkeleton() {
  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <LineSkeleton className="w-48 text-2xl font-semibold tracking-tight" />
        <Skeleton className="h-9 w-36 shrink-0 rounded-lg sm:h-8" />
      </Row>
      <Skeleton className="h-80 rounded-3xl" />
      <EventsTableSkeleton />
    </Stack>
  );
}

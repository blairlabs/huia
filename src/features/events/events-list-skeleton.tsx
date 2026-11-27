import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { EventsTableSkeleton } from "@/components/skeletons/skeleton-parts";

export function EventsListSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-24" />
        {showAction ? <Skeleton className="h-9 w-28 rounded-lg sm:h-8" /> : null}
      </Row>
      <EventsTableSkeleton rows={7} />
    </Stack>
  );
}

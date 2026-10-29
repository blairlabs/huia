import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { EventRowsSkeleton } from "@/components/skeletons/skeleton-parts";

export function EventsListSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <LineSkeleton className="text-2xl font-semibold tracking-tight w-40" />
        {showAction ? <Skeleton className="h-8 w-24 rounded-lg" /> : null}
      </Row>
      <EventRowsSkeleton count={4} />
    </Stack>
  );
}

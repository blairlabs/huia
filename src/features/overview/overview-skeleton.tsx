import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { EventsTableSkeleton, PageHeadingSkeleton } from "@/components/skeletons/skeleton-parts";
import { OverviewHeroSkeleton } from "@/features/overview/overview-hero";

export function OverviewSkeleton() {
  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <PageHeadingSkeleton title={{ base: 2, sm: 1 }} />
        <Skeleton className="h-9 w-36 shrink-0 rounded-lg sm:h-8" />
      </Row>
      <OverviewHeroSkeleton />
      <Stack gap={3}>
        <Row className="justify-between">
          <LineSkeleton className="w-20 text-lg font-semibold tracking-tight" />
          <LineSkeleton className="w-16 text-sm" />
        </Row>
        <EventsTableSkeleton />
      </Stack>
    </Stack>
  );
}

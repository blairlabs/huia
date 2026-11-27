import { Row, Stack } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { ResponsiveLines, StatGridSkeleton } from "@/components/skeletons/skeleton-parts";

export function EventOverviewSkeleton() {
  return (
    <Stack gap={6}>
      <Row className="items-start justify-between gap-3">
        <Stack gap={1} className="min-w-0">
          <ResponsiveLines title base={2} sm={1} />
          <Skeleton className="h-5 w-20 rounded-4xl" />
        </Stack>
        <Row gap={2} className="shrink-0 flex-wrap justify-end">
          <Skeleton className="h-9 w-24 rounded-lg sm:h-8" />
          <Skeleton className="h-9 w-28 rounded-lg sm:h-8" />
        </Row>
      </Row>

      <StatGridSkeleton count={3} columns="sm:grid-cols-3" />
    </Stack>
  );
}

import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { StatGridSkeleton } from "@/components/skeletons/skeleton-parts";

export function EventOverviewSkeleton() {
  return (
    <Stack gap={6}>
      <Row className="items-start justify-between">
        <Stack gap={1}>
          <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
          <Skeleton className="h-5 w-20 rounded-4xl" />
        </Stack>
        <Skeleton className="h-9 sm:h-8 w-24 shrink-0 rounded-lg" />
      </Row>

      <StatGridSkeleton count={3} columns="sm:grid-cols-3" />
    </Stack>
  );
}

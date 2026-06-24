import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/primitives";
import { StatGridSkeleton } from "./shared";

export function DashboardContentSkeleton() {
  return (
    <Stack gap={6}>
      <Skeleton className="h-8 w-48" />
      <StatGridSkeleton />
    </Stack>
  );
}

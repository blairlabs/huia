import { LineSkeleton } from "@/components/line-skeleton";
import { Stack } from "@/components/layout";
import { StatGridSkeleton } from "./shared";

export function DashboardContentSkeleton() {
  return (
    <Stack gap={6}>
      <LineSkeleton className="text-2xl font-semibold tracking-tight w-48" />
      <StatGridSkeleton />
    </Stack>
  );
}

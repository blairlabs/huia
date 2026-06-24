import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { Stack } from "@/components/layout";
import { cn } from "@/lib/utils";

export function CardTitleSkeleton({ className = "w-24" }: { className?: string }) {
  return <LineSkeleton className={cn("text-base leading-snug font-medium", className)} />;
}

export function FormFieldSkeleton({ className = "w-full" }: { className?: string }) {
  return (
    <Stack gap={2}>
      <LineSkeleton className="text-sm leading-none font-medium w-28" />
      <Skeleton className={cn("h-8 rounded-lg", className)} />
    </Stack>
  );
}

function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <LineSkeleton className="text-sm font-medium text-muted-foreground w-20" />
      </CardHeader>
      <CardContent>
        <LineSkeleton className="text-3xl font-semibold tabular-nums w-16" />
      </CardContent>
    </Card>
  );
}

export function StatGridSkeleton({
  count = 4,
  columns = "sm:grid-cols-2 lg:grid-cols-4",
}: {
  count?: number;
  columns?: string;
}) {
  return (
    <div className={`grid gap-4 ${columns}`}>
      {Array.from({ length: count }, (_, i) => (
        <StatCardSkeleton key={i} />
      ))}
    </div>
  );
}

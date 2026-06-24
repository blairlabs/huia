import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Stack } from "@/components/primitives";

export function CardTitleSkeleton({ className = "w-24" }: { className?: string }) {
  return <Skeleton className={`h-[22px] ${className}`} />;
}

export function FormFieldSkeleton({ className = "w-full" }: { className?: string }) {
  return (
    <Stack gap={2}>
      <Skeleton className="h-3.5 w-28" />
      <Skeleton className={`h-8 ${className}`} />
    </Stack>
  );
}

export function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-20" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-9 w-16" />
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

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

export function SettingsTabsHeaderSkeleton({ tabs }: { tabs: readonly string[] }) {
  return (
    <>
      <LineSkeleton className="text-2xl font-semibold tracking-tight w-32" />

      <div className="flex w-full gap-1 overflow-x-auto rounded-lg bg-muted p-[3px] sm:w-fit">
        {tabs.map((tab, index) => (
          <Skeleton
            key={tab}
            className={index === 0 ? "h-7 w-16 rounded-md bg-background" : "h-7 w-24 rounded-md"}
          />
        ))}
      </div>
    </>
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
    <div className={cn("grid gap-4", columns)}>
      {Array.from({ length: count }, (_, i) => (
        <StatCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function EventRowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <Stack gap={2}>
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="py-0">
          <CardContent className="flex items-center justify-between py-4">
            <Stack gap={1}>
              <LineSkeleton className="text-sm font-medium w-48" />
              <LineSkeleton className="text-sm text-muted-foreground w-36" />
            </Stack>
            <Skeleton className="h-5 w-16 rounded-4xl" />
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}

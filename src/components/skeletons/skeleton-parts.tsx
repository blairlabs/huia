import { Card, CardPanel, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { Stack } from "@/components/layout";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/skeletons/table-skeleton";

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
      <CardPanel>
        <LineSkeleton className="text-3xl font-semibold tabular-nums w-16" />
      </CardPanel>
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

export function EventsTableSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <TableSkeleton
      framed
      rows={rows}
      columns={[
        { id: "event", header: "Event", cell: <LineSkeleton className="w-40" /> },
        { id: "starts", header: "Starts", cell: <LineSkeleton className="w-44" /> },
        { id: "capacity", header: "Capacity", cell: <LineSkeleton className="w-24" /> },
        {
          id: "registrations",
          header: "Registrations",
          className: "text-right",
          cell: <LineSkeleton className="ms-auto w-8" />,
        },
        {
          id: "status",
          header: "Status",
          className: "text-right",
          cell: <Skeleton className="ms-auto h-5 w-24 rounded-4xl" />,
        },
      ]}
    />
  );
}

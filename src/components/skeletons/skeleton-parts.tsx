import { Card, CardPanel, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/skeletons/table-skeleton";

export function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <LineSkeleton className="text-sm font-medium text-muted-foreground w-20" />
      </CardHeader>
      <CardPanel>
        <LineSkeleton className="h-[46px] w-16" />
      </CardPanel>
    </Card>
  );
}

export const STAT_GRID_COLUMNS = "sm:grid-cols-2 lg:grid-cols-4";

export function StatGridSkeleton({
  count = 4,
  columns = STAT_GRID_COLUMNS,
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

const SINGLE_LINE = { base: 1, sm: 1 } as const;

function lineWidth(index: number): string {
  if (index === 0) return "w-48";

  if (index === 1) return "w-32";

  return "w-24";
}

export function ResponsiveLines({
  base = 1,
  sm = 1,
  title = false,
}: {
  base?: number;
  sm?: number;
  title?: boolean;
}) {
  return (
    <>
      <div className={cn("flex flex-col sm:hidden", title ? "gap-0" : "gap-1")}>
        {Array.from({ length: base }, (_, index) => (
          <LineSkeleton
            key={`base-${index}`}
            className={cn(
              title ? "text-2xl font-semibold tracking-tight" : "text-sm",
              lineWidth(index),
            )}
          />
        ))}
      </div>
      <div className={cn("hidden flex-col sm:flex", title ? "gap-0" : "gap-1")}>
        {Array.from({ length: sm }, (_, index) => (
          <LineSkeleton
            key={`sm-${index}`}
            className={cn(
              title ? "text-2xl font-semibold tracking-tight" : "text-sm",
              lineWidth(index),
            )}
          />
        ))}
      </div>
    </>
  );
}

export function PageHeadingSkeleton({
  title = SINGLE_LINE,
  description,
  gap = 1,
}: {
  title?: { base?: number; sm?: number };
  description?: { base?: number; sm?: number };
  gap?: 1 | 2;
}) {
  return (
    <Stack gap={gap}>
      <ResponsiveLines title base={title.base} sm={title.sm} />
      {description ? <ResponsiveLines base={description.base} sm={description.sm} /> : null}
    </Stack>
  );
}

export function EventsTableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <TableSkeleton
      framed
      frameClassName="@container"
      rows={rows}
      columns={[
        {
          id: "event",
          header: "Event",
          className: "pl-4",
          cell: (
            <Stack gap={1} className="items-start">
              <LineSkeleton className="text-sm font-medium w-40" />
              <span className="@md:hidden">
                <Skeleton className="h-5 w-16 rounded-4xl" />
              </span>
            </Stack>
          ),
        },
        {
          id: "starts",
          header: "Starts",
          className: "hidden text-muted-foreground @xl:table-cell",
          cell: <LineSkeleton className="text-sm w-44" />,
        },
        {
          id: "capacity",
          header: "Capacity",
          className: "hidden @3xl:table-cell",
          cell: (
            <Row gap={2}>
              <Skeleton className="h-1.5 w-20 rounded-full" />
              <LineSkeleton className="text-sm text-muted-foreground w-16" />
            </Row>
          ),
        },
        {
          id: "registrations",
          header: "Registrations",
          className: "pr-4 text-right @md:pr-2",
          cell: <LineSkeleton className="ms-auto text-sm tabular-nums w-8" />,
        },
        {
          id: "status",
          header: "Status",
          className: "hidden pr-4 text-right @md:table-cell",
          cell: <Skeleton className="ms-auto h-5 w-16 rounded-4xl" />,
        },
      ]}
    />
  );
}

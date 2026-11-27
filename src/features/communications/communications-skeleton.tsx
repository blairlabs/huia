import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { Card, CardPanel } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { StatCardSkeleton } from "@/components/skeletons/skeleton-parts";
import { TableSkeleton } from "@/components/skeletons/table-skeleton";

const campaignSubjectWidths = ["w-56", "w-44", "w-64", "w-36"];
const dateWidths = ["w-32", "w-28", "w-36", "w-24"];
const attendeeNameWidths = ["w-32", "w-40", "w-28"];
const attendeeEmailWidths = ["w-48", "w-56", "w-44"];

function HeaderSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Row className="items-start justify-between gap-3">
      <Stack gap={1}>
        <LineSkeleton className="w-44 text-2xl font-semibold tracking-tight" />
        <LineSkeleton className="w-72 text-sm text-muted-foreground" />
      </Stack>
      {showAction ? <Skeleton className="h-9 w-28 shrink-0 rounded-lg sm:h-8" /> : null}
    </Row>
  );
}

function CampaignSubjectCellSkeleton(rowIndex: number) {
  return (
    <LineSkeleton
      className={cn(
        "text-sm font-medium",
        campaignSubjectWidths[rowIndex % campaignSubjectWidths.length],
      )}
    />
  );
}

function AttendeeNameCellSkeleton(rowIndex: number) {
  return (
    <LineSkeleton
      className={cn(
        "text-sm font-medium",
        attendeeNameWidths[rowIndex % attendeeNameWidths.length],
      )}
    />
  );
}

function AttendeeEmailCellSkeleton(rowIndex: number) {
  return (
    <LineSkeleton
      className={cn(
        "text-sm text-muted-foreground",
        attendeeEmailWidths[rowIndex % attendeeEmailWidths.length],
      )}
    />
  );
}

function StatusCellSkeleton(rowIndex: number) {
  return <Skeleton className={cn("h-5 rounded-4xl", rowIndex % 2 === 0 ? "w-16" : "w-20")} />;
}

function CountCellSkeleton(rowIndex: number) {
  return (
    <LineSkeleton
      className={cn("ms-auto text-sm tabular-nums", rowIndex % 2 === 0 ? "w-12" : "w-16")}
    />
  );
}

function DateCellSkeleton(rowIndex: number) {
  return (
    <LineSkeleton
      className={cn("text-sm text-muted-foreground", dateWidths[rowIndex % dateWidths.length])}
    />
  );
}

function CampaignsTableSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <TableSkeleton
      rows={rows}
      columns={[
        { id: "subject", header: "Subject", cell: CampaignSubjectCellSkeleton },
        { id: "status", header: "Status", cell: StatusCellSkeleton },
        {
          id: "sent",
          header: <span className="block text-right">Recipients</span>,
          className: "text-right",
          cell: CountCellSkeleton,
        },
        { id: "when", header: "When", cell: DateCellSkeleton },
      ]}
    />
  );
}

export function CommunicationsSkeleton() {
  return (
    <Stack gap={6}>
      <HeaderSkeleton />
      <CampaignsTableSkeleton />
    </Stack>
  );
}

export function CommunicationComposeSkeleton() {
  return (
    <Stack gap={6}>
      <LineSkeleton className="w-28 text-2xl font-semibold tracking-tight" />
      <Stack gap={4}>
        <Stack gap={2}>
          <LineSkeleton className="w-16 text-sm leading-none font-medium" />
          <Skeleton className="h-8 w-full rounded-lg" />
        </Stack>
        <Stack gap={2}>
          <LineSkeleton className="w-20 text-sm leading-none font-medium" />
          <Skeleton className="h-[228px] w-full rounded-lg" />
        </Stack>
        <Row className="justify-between">
          <LineSkeleton className="w-32 text-sm font-medium" />
          <Skeleton className="h-5 w-9 rounded-full" />
        </Row>
        <Row gap={3} className="flex-wrap items-center justify-between">
          <LineSkeleton className="w-72 max-w-full text-sm text-muted-foreground" />
          <Row gap={2}>
            <Skeleton className="h-9 w-32 rounded-lg sm:h-8" />
            <Skeleton className="h-9 w-24 rounded-lg sm:h-8" />
          </Row>
        </Row>
      </Stack>
    </Stack>
  );
}

export function CommunicationDetailSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Row className="items-start justify-between gap-3">
          <LineSkeleton className="w-80 max-w-full text-2xl font-semibold tracking-tight" />
          <Row gap={2} className="shrink-0">
            <Skeleton className="h-5 w-20 rounded-4xl" />
            <Skeleton className="h-8 w-16 rounded-lg" />
          </Row>
        </Row>
        <LineSkeleton className="w-48 text-sm text-muted-foreground" />
      </Stack>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCardSkeleton />
        <StatCardSkeleton />
      </div>

      <Card>
        <CardPanel>
          <Stack gap={2}>
            <LineSkeleton className="w-full text-sm text-muted-foreground" />
            <LineSkeleton className="w-11/12 text-sm text-muted-foreground" />
            <LineSkeleton className="w-10/12 text-sm text-muted-foreground" />
            <LineSkeleton className="w-8/12 text-sm text-muted-foreground" />
          </Stack>
        </CardPanel>
      </Card>

      <Stack gap={2}>
        <LineSkeleton className="w-24 text-lg font-semibold tracking-tight" />
        <TableSkeleton
          rows={5}
          columns={[
            { id: "name", header: "Name", cell: AttendeeNameCellSkeleton },
            { id: "email", header: "Email", cell: AttendeeEmailCellSkeleton },
            { id: "status", header: "Status", cell: StatusCellSkeleton },
          ]}
        />
      </Stack>
    </Stack>
  );
}

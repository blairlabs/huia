import { LineSkeleton } from "@/components/line-skeleton";
import { Row, Stack } from "@/components/layout";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { FormFieldSkeleton } from "./shared";
import { TableSkeleton } from "./table-skeleton";

const campaignSubjectWidths = ["w-56", "w-44", "w-64", "w-36"];
const dateWidths = ["w-32", "w-28", "w-36", "w-24"];
const attendeeNameWidths = ["w-32", "w-40", "w-28"];
const attendeeEmailWidths = ["w-48", "w-56", "w-44"];

function HeaderSkeleton({ showAction = true }: { showAction?: boolean }) {
  return (
    <Row className="items-start justify-between gap-3">
      <Stack gap={1}>
        <LineSkeleton className="w-48 text-2xl font-semibold tracking-tight" />
        <LineSkeleton className="w-72 text-sm text-muted-foreground" />
      </Stack>
      {showAction ? <Skeleton className="h-9 w-28 shrink-0 rounded-lg" /> : null}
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

function StatusCellSkeleton(rowIndex: number) {
  return <Skeleton className={cn("h-5 rounded-4xl", rowIndex % 2 === 0 ? "w-16" : "w-20")} />;
}

function CountCellSkeleton(rowIndex: number) {
  return (
    <LineSkeleton
      className={cn("ml-auto text-sm tabular-nums", rowIndex % 2 === 0 ? "w-12" : "w-16")}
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

function CampaignsTableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <TableSkeleton
      rows={rows}
      columns={[
        {
          id: "subject",
          header: <LineSkeleton className="w-14 text-sm font-medium" />,
          cell: CampaignSubjectCellSkeleton,
        },
        {
          id: "status",
          header: <LineSkeleton className="w-12 text-sm font-medium" />,
          cell: StatusCellSkeleton,
        },
        {
          id: "sent",
          className: "text-right",
          header: <LineSkeleton className="ml-auto w-8 text-sm font-medium" />,
          cell: CountCellSkeleton,
        },
        {
          id: "when",
          header: <LineSkeleton className="w-10 text-sm font-medium" />,
          cell: DateCellSkeleton,
        },
      ]}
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

function UnsubscribedTableSkeleton() {
  return (
    <TableSkeleton
      rows={3}
      columns={[
        {
          id: "name",
          header: <LineSkeleton className="w-10 text-sm font-medium" />,
          cell: AttendeeNameCellSkeleton,
        },
        {
          id: "email",
          header: <LineSkeleton className="w-12 text-sm font-medium" />,
          cell: AttendeeEmailCellSkeleton,
        },
      ]}
    />
  );
}

export function CommunicationsSkeleton() {
  return (
    <Stack gap={6}>
      <HeaderSkeleton />
      <CampaignsTableSkeleton />

      <Stack gap={2}>
        <LineSkeleton className="w-32 text-lg font-semibold tracking-tight" />
        <LineSkeleton className="w-[36rem] text-sm text-muted-foreground" />
        <LineSkeleton className="w-96 text-sm text-muted-foreground" />
        <UnsubscribedTableSkeleton />
      </Stack>
    </Stack>
  );
}

function VariableButtonsSkeleton() {
  return (
    <Stack gap={2}>
      <LineSkeleton className="w-28 text-sm font-medium" />
      <LineSkeleton className="w-96 text-sm text-muted-foreground" />
      <Row gap={2} className="flex-wrap">
        <Skeleton className="h-7 w-16 rounded-lg" />
        <Skeleton className="h-7 w-20 rounded-lg" />
        <Skeleton className="h-7 w-24 rounded-lg" />
        <Skeleton className="h-7 w-18 rounded-lg" />
      </Row>
    </Stack>
  );
}

export function CommunicationComposeSkeleton() {
  return (
    <Stack gap={6}>
      <LineSkeleton className="w-32 text-2xl font-semibold tracking-tight" />

      <Card>
        <CardContent>
          <Stack gap={4}>
            <LineSkeleton className="w-72 text-sm text-muted-foreground" />
            <FormFieldSkeleton />
            <Stack gap={2}>
              <LineSkeleton className="w-16 text-sm leading-none font-medium" />
              <Skeleton className="h-52 rounded-lg" />
            </Stack>
            <VariableButtonsSkeleton />
            <Row className="justify-between rounded-lg border p-3">
              <LineSkeleton className="w-32 text-sm font-medium" />
              <Skeleton className="h-5 w-9 rounded-full" />
            </Row>
            <Skeleton className="h-8 w-24 rounded-lg" />
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}

function StatCardSkeleton({ labelWidth, valueWidth }: { labelWidth: string; valueWidth: string }) {
  return (
    <Card>
      <CardContent>
        <Stack gap={0}>
          <LineSkeleton className={cn("text-sm text-muted-foreground", labelWidth)} />
          <LineSkeleton className={cn("text-2xl font-semibold tabular-nums", valueWidth)} />
        </Stack>
      </CardContent>
    </Card>
  );
}

function DeliveriesTableSkeleton() {
  return (
    <TableSkeleton
      rows={5}
      columns={[
        {
          id: "name",
          header: <LineSkeleton className="w-10 text-sm font-medium" />,
          cell: AttendeeNameCellSkeleton,
        },
        {
          id: "email",
          header: <LineSkeleton className="w-12 text-sm font-medium" />,
          cell: AttendeeEmailCellSkeleton,
        },
        {
          id: "status",
          header: <LineSkeleton className="w-12 text-sm font-medium" />,
          cell: StatusCellSkeleton,
        },
      ]}
    />
  );
}

export function CommunicationDetailSkeleton() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Row className="items-start justify-between gap-3">
          <LineSkeleton className="w-80 text-2xl font-semibold tracking-tight" />
          <Row gap={2} className="shrink-0">
            <Skeleton className="h-5 w-20 rounded-4xl" />
            <Skeleton className="h-8 w-16 rounded-lg" />
          </Row>
        </Row>
        <LineSkeleton className="w-48 text-sm text-muted-foreground" />
      </Stack>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCardSkeleton labelWidth="w-20" valueWidth="w-12" />
        <StatCardSkeleton labelWidth="w-8" valueWidth="w-10" />
        <StatCardSkeleton labelWidth="w-12" valueWidth="w-10" />
        <StatCardSkeleton labelWidth="w-36" valueWidth="w-10" />
      </div>

      <Card>
        <CardContent>
          <Stack gap={2}>
            <LineSkeleton className="w-full text-sm text-muted-foreground" />
            <LineSkeleton className="w-11/12 text-sm text-muted-foreground" />
            <LineSkeleton className="w-10/12 text-sm text-muted-foreground" />
            <LineSkeleton className="w-8/12 text-sm text-muted-foreground" />
          </Stack>
        </CardContent>
      </Card>

      <Stack gap={2}>
        <LineSkeleton className="w-24 text-lg font-semibold tracking-tight" />
        <DeliveriesTableSkeleton />
      </Stack>
    </Stack>
  );
}

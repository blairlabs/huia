import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useMutation, usePaginatedQuery } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { asId } from "@/lib/ids";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CampaignStatusBadge } from "@/components/dashboard/communications/status-badge";
import { SendScheduledEmailDialog } from "@/components/dashboard/communications/send-scheduled-email-dialog";
import { StatCard } from "@/components/stat-card";
import { CommunicationDetailSkeleton } from "@/components/dashboard/skeletons/communications-skeleton";
import { formatDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";
import { useOrg } from "@/lib/use-org";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { toast } from "sonner";

export const Route = createFileRoute("/dashboard/events/$event/communications/$campaignId")({
  component: CampaignDetail,
});

type DeliveryStatus = Doc<"emailDeliveries">["status"];

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

const DELIVERY_PAGE_SIZE = 50;

const deliveryStatusConfig: Record<DeliveryStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: "Pending", variant: "secondary" },
  queued: { label: "Queued", variant: "secondary" },
  sent: { label: "Sent", variant: "default" },
  delivered: { label: "Delivered", variant: "default" },
  bounced: { label: "Bounced", variant: "destructive" },
  complained: { label: "Marked as spam", variant: "destructive" },
  failed: { label: "Failed", variant: "destructive" },
};

const deliveryStatuses = Object.keys(deliveryStatusConfig).filter(isDeliveryStatus);

const statusFilterOptions = [
  { value: "", label: "All statuses" },
  ...deliveryStatuses.map((value) => ({ value, label: deliveryStatusConfig[value].label })),
];

function isDeliveryStatus(value: string): value is DeliveryStatus {
  return value in deliveryStatusConfig;
}

function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  const { label, variant } = deliveryStatusConfig[status];

  return <Badge variant={variant}>{label}</Badge>;
}

function Deliveries({
  eventId,
  campaignId,
}: {
  eventId: Id<"events">;
  campaignId: Id<"emailCampaigns">;
}) {
  const [status, setStatus] = useState<DeliveryStatus | undefined>(undefined);

  const {
    results,
    status: loadStatus,
    loadMore,
  } = usePaginatedQuery(
    api.communications.listDeliveries,
    { eventId, campaignId, status },
    { initialNumItems: DELIVERY_PAGE_SIZE },
  );

  return (
    <Stack gap={2}>
      <Row className="justify-between">
        <Text variant="subheading">Deliveries</Text>
        <Select
          items={statusFilterOptions}
          value={status ?? ""}
          onValueChange={(value) => setStatus(value && isDeliveryStatus(value) ? value : undefined)}
        >
          <SelectTrigger size="sm" aria-label="Filter deliveries by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {statusFilterOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      {loadStatus === "LoadingFirstPage" ? null : results.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No deliveries.</EmptyTitle>
            <EmptyDescription>
              {status === undefined
                ? "Deliveries will appear here once this email starts sending."
                : "No deliveries have this status."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {results.map((delivery) => (
              <TableRow key={delivery._id}>
                <TableCell className="font-medium">{delivery.participantName ?? "—"}</TableCell>
                <TableCell>
                  <Text variant="muted">{delivery.toAddress}</Text>
                </TableCell>
                <TableCell>
                  <Row gap={2}>
                    <DeliveryStatusBadge status={delivery.status} />
                    {delivery.error ? (
                      <Text variant="muted" className="text-xs">
                        {delivery.error}
                      </Text>
                    ) : null}
                  </Row>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {loadStatus === "CanLoadMore" || loadStatus === "LoadingMore" ? (
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={loadStatus === "LoadingMore"}
          onClick={() => loadMore(DELIVERY_PAGE_SIZE)}
        >
          {loadStatus === "LoadingMore" ? "Loading…" : "Load more"}
        </Button>
      ) : null}
    </Stack>
  );
}

function CampaignDetail() {
  const { event, campaignId } = Route.useParams();
  const eventId = asId<"events">(event);
  const { isAdmin } = useOrg();
  const timeZone = useOrgTimeZone();

  const { data } = useQuery(
    convexQuery(api.communications.getCampaign, {
      eventId,
      campaignId: asId<"emailCampaigns">(campaignId),
    }),
  );

  const cancelScheduled = useMutation(api.communications.cancelScheduled);

  if (data === undefined) return <CommunicationDetailSkeleton />;

  if (data === null) throw notFound();

  const { campaign, problemCount, problemCountCapped } = data;

  async function cancel() {
    try {
      await cancelScheduled({ campaignId: campaign._id });
      toast.success("Scheduled email cancelled");
    } catch (err) {
      toastError(err, "Could not cancel");
    }
  }

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Row className="justify-between">
          <Text variant="title">{campaign.subject}</Text>
          <Row gap={2}>
            <CampaignStatusBadge status={campaign.status} />
            {campaign.status === "scheduled" && isAdmin ? (
              <>
                {campaign.scheduledFor ? (
                  <SendScheduledEmailDialog
                    campaignId={campaign._id}
                    scheduledFor={campaign.scheduledFor}
                  >
                    <Button variant="outline" size="sm">
                      Send now
                    </Button>
                  </SendScheduledEmailDialog>
                ) : null}
                <Button variant="outline" size="sm" onClick={() => void cancel()}>
                  Cancel
                </Button>
              </>
            ) : null}
          </Row>
        </Row>
        {campaign.status === "scheduled" && campaign.scheduledFor ? (
          <Text variant="muted">
            Scheduled for {formatDateTime(campaign.scheduledFor, timeZone)}
          </Text>
        ) : campaign.sentAt ? (
          <Text variant="muted">Sent {formatDateTime(campaign.sentAt, timeZone)}</Text>
        ) : null}
      </Stack>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Recipients" value={campaign.recipientCount} />
        <StatCard
          label="Failed, bounced or spam"
          value={problemCountCapped ? `${problemCount}+` : problemCount}
        />
      </div>

      <Card>
        <CardContent>
          <Text variant="muted" className="whitespace-pre-wrap">
            {campaign.body}
          </Text>
        </CardContent>
      </Card>

      <Deliveries eventId={eventId} campaignId={campaign._id} />
    </Stack>
  );
}

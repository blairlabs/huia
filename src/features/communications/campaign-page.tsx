import { MailIcon } from "lucide-react";
import { useState } from "react";
import { notFound } from "@tanstack/react-router";
import { useMutation, usePaginatedQuery } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { asId } from "@/lib/ids";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import type { BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import {
  Select,
  SelectPopup,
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
import { StatCard } from "@/components/stat-card";
import { PageLoading } from "@/components/page-loading";
import { RichTextRenderer } from "@/components/rich-text/rich-text-renderer";
import { SendScheduledEmailDialog } from "@/features/communications/send-scheduled-email-dialog";
import { CampaignStatusBadge } from "@/features/communications/status-badge";
import { formatDateTime } from "@/lib/format";
import { toast, toastError } from "@/lib/toast";
import { useOrg } from "@/lib/use-org";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { EmptyState } from "@/components/empty-state";
import { DELIVERY_STATUSES } from "@/shared/delivery-status";
import type { DeliveryStatus } from "@/shared/delivery-status";

type BadgeVariant = BadgeProps["variant"];

const DELIVERY_PAGE_SIZE = 50;

const deliveryStatusConfig: Record<DeliveryStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: "Pending", variant: "secondary" },
  queued: { label: "Queued", variant: "secondary" },
  sent: { label: "Sent", variant: "info" },
  delivered: { label: "Delivered", variant: "success" },
  bounced: { label: "Bounced", variant: "error" },
  complained: { label: "Marked as spam", variant: "error" },
  failed: { label: "Failed", variant: "error" },
  suppressed: { label: "Suppressed", variant: "warning" },
};

const deliveryStatuses: readonly DeliveryStatus[] = DELIVERY_STATUSES;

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
    api.communications.campaigns.listDeliveries,
    { eventId, campaignId, status },
    { initialNumItems: DELIVERY_PAGE_SIZE },
  );

  return (
    <Stack gap={3}>
      <Row className="justify-between">
        <Text variant="subheading">Deliveries</Text>
        <Select
          items={statusFilterOptions}
          value={status ?? ""}
          onValueChange={(value) => setStatus(value && isDeliveryStatus(value) ? value : undefined)}
        >
          <SelectTrigger size="sm" className="w-44" aria-label="Filter deliveries by status">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup align="end">
            {statusFilterOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </Row>
      {loadStatus !== "LoadingFirstPage" && results.length === 0 ? (
        <EmptyState
          bordered
          icon={MailIcon}
          title="No deliveries"
          description={
            status === undefined
              ? "Deliveries will appear here once this email starts sending."
              : "No deliveries have this status."
          }
        />
      ) : null}
      {results.length > 0 ? (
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
      ) : null}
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

function campaignTiming(
  campaign: Pick<Doc<"emailCampaigns">, "status" | "scheduledFor" | "sentAt">,
  timeZone: string,
): string | null {
  if (campaign.status === "scheduled" && campaign.scheduledFor) {
    return `Scheduled for ${formatDateTime(campaign.scheduledFor, timeZone)}`;
  }

  if (campaign.sentAt) return `Sent ${formatDateTime(campaign.sentAt, timeZone)}`;

  return null;
}

/**
 * Email Campaign page showing the Campaign's status, recipients, body and paginated deliveries in
 * the Organisation time zone, with Admin controls to send a scheduled Campaign early or cancel it.
 */
export function CampaignPage({ event, campaignId }: { event: string; campaignId: string }) {
  const eventId = asId<"events">(event);
  const { isAdmin } = useOrg();
  const timeZone = useOrgTimeZone();

  const { data } = useQuery(
    convexQuery(api.communications.campaigns.getCampaign, {
      eventId,
      campaignId: asId<"emailCampaigns">(campaignId),
    }),
  );

  const cancelScheduled = useMutation(api.communications.campaigns.cancelScheduled);

  if (data === undefined) return <PageLoading label="Loading email campaign" />;

  if (data === null) throw notFound();

  const { campaign, problemCount, problemCountCapped } = data;
  const timing = campaignTiming(campaign, timeZone);

  async function cancel() {
    try {
      await cancelScheduled({ campaignId: campaign._id });
      toast.success("Scheduled email cancelled");
    } catch (cause) {
      toastError(cause, "Could not cancel. Try again.");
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
        {timing ? <Text variant="muted">{timing}</Text> : null}
      </Stack>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Recipients" value={campaign.recipientCount} />
        <StatCard
          label="Not delivered"
          value={problemCount}
          suffix={problemCountCapped ? "+" : undefined}
        />
      </div>

      <Card>
        <CardPanel>
          <RichTextRenderer content={campaign.body} />
        </CardPanel>
      </Card>

      <Deliveries eventId={eventId} campaignId={campaign._id} />
    </Stack>
  );
}

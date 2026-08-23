import { createFileRoute, notFound } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CampaignStatusBadge } from "@/components/dashboard/communications/status-badge";
import { StatCard } from "@/components/dashboard/stat-card";
import { CommunicationDetailSkeleton } from "@/components/dashboard/skeletons";
import { LIST_LIMIT } from "@/convex/lib/limits";
import { formatDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";
import { toast } from "sonner";

export const Route = createFileRoute("/dashboard/$org/events/$event/communications/$campaignId")({
  component: CampaignDetail,
});

type DeliveryStatus = Doc<"emailDeliveries">["status"];

function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  if (status === "sent") return <Badge>Sent</Badge>;
  if (status === "failed") return <Badge variant="destructive">Failed</Badge>;
  if (status === "skipped") return <Badge variant="outline">Skipped</Badge>;
  return <Badge variant="secondary">Pending</Badge>;
}

function CampaignDetail() {
  const { event, campaignId } = Route.useParams();
  const eventId = event as Id<"events">;
  const data = useQuery(api.communications.getCampaign, {
    eventId,
    campaignId: campaignId as Id<"emailCampaigns">,
  });
  const cancelScheduled = useMutation(api.communications.cancelScheduled);

  if (data === undefined) return <CommunicationDetailSkeleton />;
  if (data === null) throw notFound();

  const { campaign, deliveries, hasMore } = data;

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
            {campaign.status === "scheduled" ? (
              <Button variant="outline" size="sm" onClick={() => void cancel()}>
                Cancel
              </Button>
            ) : null}
          </Row>
        </Row>
        {campaign.status === "scheduled" && campaign.scheduledFor ? (
          <Text variant="muted">Scheduled for {formatDateTime(campaign.scheduledFor)}</Text>
        ) : campaign.sentAt ? (
          <Text variant="muted">Sent {formatDateTime(campaign.sentAt)}</Text>
        ) : null}
      </Stack>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Recipients" value={campaign.recipientCount} />
        <StatCard label="Sent" value={campaign.sentCount} />
        <StatCard label="Failed" value={campaign.failedCount} />
        <StatCard label="Unsubscribed (skipped)" value={campaign.skippedCount} />
      </div>

      <Card>
        <CardContent>
          <Text variant="muted" className="whitespace-pre-wrap">
            {campaign.body}
          </Text>
        </CardContent>
      </Card>

      <Stack gap={2}>
        <Text variant="title" className="text-lg">
          Deliveries
        </Text>
        {deliveries.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No deliveries yet.</EmptyTitle>
              <EmptyDescription>
                Delivery attempts will appear here if this email generates any sends.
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
              {deliveries.map((delivery) => (
                <TableRow key={delivery._id}>
                  <TableCell className="font-medium">{delivery.attendeeName ?? "—"}</TableCell>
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
        {hasMore ? (
          <Text variant="muted">Showing the {LIST_LIMIT} most recent deliveries.</Text>
        ) : null}
      </Stack>
    </Stack>
  );
}

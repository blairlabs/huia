import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CampaignStatusBadge } from "@/components/dashboard/communications/status-badge";
import { formatDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";
import { toast } from "sonner";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/$org/events/$event/communications/$campaignId")({
  component: CampaignDetail,
});

type DeliveryStatus = "pending" | "sent" | "failed";

function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  if (status === "sent") return <Badge>Sent</Badge>;
  if (status === "failed") return <Badge variant="destructive">Failed</Badge>;
  return <Badge variant="secondary">Pending</Badge>;
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Stack gap={0}>
      <Text variant="muted">{label}</Text>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
    </Stack>
  );
}

function CampaignDetail() {
  const { eventId } = useEvent();
  const { org, campaignId } = Route.useParams();
  const data = useQuery(api.communications.getCampaign, {
    campaignId: campaignId as Id<"emailCampaigns">,
  });
  const cancelScheduled = useMutation(api.communications.cancelScheduled);

  if (data === undefined) return <Skeleton className="h-96 w-full" />;
  if (data === null) throw notFound();

  const { campaign, deliveries } = data;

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
        <Link
          to="/dashboard/$org/events/$event/communications"
          params={{ org, event: eventId }}
          className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={16} />
          Communications
        </Link>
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

      <Card>
        <CardContent>
          <Row gap={8} className="flex-wrap">
            <Stat label="Recipients" value={campaign.recipientCount} />
            <Stat label="Sent" value={campaign.sentCount} />
            <Stat label="Failed" value={campaign.failedCount} />
            <Stat label="Unsubscribed (skipped)" value={campaign.skippedCount} />
          </Row>
        </CardContent>
      </Card>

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
          <Text variant="muted">No deliveries yet.</Text>
        ) : (
          <Card>
            <CardContent className="p-0">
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
            </CardContent>
          </Card>
        )}
      </Stack>
    </Stack>
  );
}

import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Mail01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { buttonVariants } from "@/components/ui/button";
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
import { CommunicationsSkeleton } from "@/components/dashboard/skeletons/communications-skeleton";
import { cn } from "@/lib/utils";
import { LIST_LIMIT } from "@/shared/limits";
import { formatDateTime } from "@/lib/format";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";

export const Route = createFileRoute("/dashboard/events/$event/communications/")({
  component: Communications,
});

function Communications() {
  const { eventId } = useEvent();
  const { isAdmin } = useOrg();
  const timeZone = useOrgTimeZone();

  const { data: campaigns } = useQuery(convexQuery(api.communications.listForEvent, { eventId }));

  if (campaigns === undefined) {
    return <CommunicationsSkeleton />;
  }

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <Text variant="title">Communications</Text>
          <Text variant="muted">Email your participants, now or scheduled.</Text>
        </Stack>
        {isAdmin ? (
          <Link
            to="/dashboard/events/$event/communications/new"
            params={{ event: eventId }}
            className={cn(buttonVariants({}))}
          >
            <HugeiconsIcon icon={Mail01Icon} size={16} />
            New email
          </Link>
        ) : null}
      </Row>

      {campaigns.items.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No emails yet</EmptyTitle>
            <EmptyDescription>
              {isAdmin
                ? "Compose an email to send to everyone registered for this event."
                : "Only admins can send emails."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Subject</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Recipients</TableHead>
              <TableHead>When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaigns.items.map((campaign) => (
              <TableRow key={campaign._id}>
                <TableCell>
                  <Link
                    to="/dashboard/events/$event/communications/$campaignId"
                    params={{ event: eventId, campaignId: campaign._id }}
                    className="font-medium hover:underline"
                  >
                    {campaign.subject}
                  </Link>
                </TableCell>
                <TableCell>
                  <CampaignStatusBadge status={campaign.status} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{campaign.recipientCount}</TableCell>
                <TableCell>
                  <Text variant="muted">
                    {campaign.status === "scheduled" && campaign.scheduledFor
                      ? formatDateTime(campaign.scheduledFor, timeZone)
                      : campaign.sentAt
                        ? formatDateTime(campaign.sentAt, timeZone)
                        : formatDateTime(campaign._creationTime, timeZone)}
                  </Text>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {campaigns.hasMore ? (
        <Text variant="muted">Showing the {LIST_LIMIT} most recent emails.</Text>
      ) : null}
    </Stack>
  );
}

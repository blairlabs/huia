import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Mail01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { buttonVariants } from "@/components/ui/button";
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
import { Skeleton } from "@/components/ui/skeleton";
import { CampaignStatusBadge } from "@/components/dashboard/communications/status-badge";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { useEvent } from "@/lib/use-event";

export const Route = createFileRoute("/dashboard/$org/events/$event/communications/")({
  component: Communications,
});

function Communications() {
  const { eventId } = useEvent();
  const { org } = Route.useParams();
  const campaigns = useQuery(api.communications.listForEvent, { eventId });
  const unsubscribed = useQuery(api.communications.listUnsubscribed, { eventId });

  if (campaigns === undefined || unsubscribed === undefined) {
    return <Skeleton className="h-64 w-full" />;
  }

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <Stack gap={1}>
          <Text variant="title">Communications</Text>
          <Text variant="muted">Email your attendees, now or scheduled.</Text>
        </Stack>
        <Link
          to="/dashboard/$org/events/$event/communications/new"
          params={{ org, event: eventId }}
          className={cn(buttonVariants({}))}
        >
          <HugeiconsIcon icon={Mail01Icon} size={16} />
          New email
        </Link>
      </Row>

      {campaigns.length === 0 ? (
        <Empty className="py-8">
          <EmptyHeader>
            <EmptyTitle>No emails yet</EmptyTitle>
            <EmptyDescription>
              Compose an email to send to everyone registered for this event.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Sent</TableHead>
                  <TableHead>When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((campaign) => (
                  <TableRow key={campaign._id}>
                    <TableCell>
                      <Link
                        to="/dashboard/$org/events/$event/communications/$campaignId"
                        params={{ org, event: eventId, campaignId: campaign._id }}
                        className="font-medium hover:underline"
                      >
                        {campaign.subject}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <CampaignStatusBadge status={campaign.status} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {campaign.sentCount}/{campaign.recipientCount}
                    </TableCell>
                    <TableCell>
                      <Text variant="muted">
                        {campaign.status === "scheduled" && campaign.scheduledFor
                          ? formatDateTime(campaign.scheduledFor)
                          : campaign.sentAt
                            ? formatDateTime(campaign.sentAt)
                            : formatDateTime(campaign._creationTime)}
                      </Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Stack gap={2}>
        <Text variant="title" className="text-lg">
          Unsubscribed
        </Text>
        <Text variant="muted">
          Attendees who opted out of emails. They remain registered for the event but won't receive
          any emails.
        </Text>
        {unsubscribed.length === 0 ? (
          <Text variant="muted">No one has unsubscribed.</Text>
        ) : (
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unsubscribed.map((reg) => (
                    <TableRow key={reg._id}>
                      <TableCell className="font-medium">{reg.attendeeName}</TableCell>
                      <TableCell>
                        <Text variant="muted">{reg.attendeeEmail}</Text>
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

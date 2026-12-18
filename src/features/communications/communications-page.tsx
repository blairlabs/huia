import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { MailIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ContentPage } from "@/components/content-page";
import { PageLoading } from "@/components/page-loading";
import { Text } from "@/components/text";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CampaignStatusBadge } from "@/features/communications/status-badge";
import { formatDateTime } from "@/lib/format";
import { LIST_LIMIT } from "@/shared/limits";
import { useEvent } from "@/lib/use-event";
import { useOrg } from "@/lib/use-org";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { NoEmailsEmptyState } from "@/features/communications/no-emails-empty-state";

/**
 * Event Communications page listing recent Campaigns, with a composer link for Admins and an empty
 * state when the Event has no emails.
 */
export function CommunicationsPage() {
  const { eventId } = useEvent();
  const { isAdmin } = useOrg();
  const timeZone = useOrgTimeZone();

  const { data: campaigns } = useQuery(
    convexQuery(api.communications.campaigns.listForEvent, { eventId }),
  );

  if (campaigns === undefined) {
    return <PageLoading label="Loading communications" />;
  }

  return (
    <ContentPage
      title="Communications"
      description={<Text variant="muted">Email your participants, now or scheduled.</Text>}
      action={
        isAdmin ? (
          <Button
            render={
              <Link to="/dashboard/events/$event/communications/new" params={{ event: eventId }} />
            }
          >
            <MailIcon />
            New email
          </Button>
        ) : null
      }
    >
      {campaigns.items.length === 0 ? (
        <NoEmailsEmptyState eventId={eventId} isAdmin={isAdmin} />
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
                  <TextLink
                    className="font-medium"
                    render={
                      <Link
                        to="/dashboard/events/$event/communications/$campaignId"
                        params={{ event: eventId, campaignId: campaign._id }}
                      />
                    }
                  >
                    {campaign.subject}
                  </TextLink>
                </TableCell>
                <TableCell>
                  <CampaignStatusBadge status={campaign.status} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{campaign.recipientCount}</TableCell>
                <TableCell>
                  <Text variant="muted">
                    {formatDateTime(
                      campaign.status === "scheduled" && campaign.scheduledFor
                        ? campaign.scheduledFor
                        : (campaign.sentAt ?? campaign._creationTime),
                      timeZone,
                    )}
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
    </ContentPage>
  );
}

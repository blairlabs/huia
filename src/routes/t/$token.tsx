import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Brand } from "@/components/brand";
import { QrCode } from "@/components/qr-code";
import { TicketSkeleton } from "@/components/public/skeletons";
import { formatEventDates } from "@/lib/format";

export const Route = createFileRoute("/t/$token")({ component: Ticket });

function Ticket() {
  const { token } = Route.useParams();
  const data = useQuery(api.tickets.getByAccessToken, { accessToken: token });
  const isLoading = data === undefined;
  const isNotFound = data === null;

  if (isLoading) return <TicketSkeleton />;
  if (isNotFound) throw notFound();

  const { registration, event, org, checkInToken, checkedInAt } = data;
  const isCancelled = registration.status === "cancelled";
  const isCheckedIn = checkedInAt !== null;

  return (
    <Container size="md" className="flex min-h-svh flex-col">
      <Brand to="/home" className="mb-8" />
      <Card>
        <CardContent className="py-8">
          <Stack gap={6} className="items-center text-center">
            <Stack gap={1}>
              <Text variant="muted">{org.name}</Text>
              <Text variant="title">{event.name}</Text>
              <Text variant="muted">{formatEventDates(event.startDate, event.endDate)}</Text>
              {event.location ? <Text variant="muted">{event.location}</Text> : null}
            </Stack>

            {isCancelled ? (
              <Badge variant="destructive">Cancelled</Badge>
            ) : isCheckedIn ? (
              <Badge>Checked in</Badge>
            ) : (
              <QrCode value={checkInToken} />
            )}

            <Stack gap={0}>
              <span className="font-medium">{registration.attendeeName}</span>
              <Text variant="muted">{registration.attendeeEmail}</Text>
            </Stack>

            {!isCancelled && !isCheckedIn ? (
              <Text variant="muted">Show this QR code at the door to check in.</Text>
            ) : null}
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
}

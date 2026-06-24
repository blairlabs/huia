import { createFileRoute, notFound } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { CenteredMessage, Muted, PageTitle, Stack } from "@/components/primitives";
import { Brand } from "@/components/brand";
import { QrCode } from "@/components/qr-code";
import { formatEventDates } from "@/lib/format";

export const Route = createFileRoute("/t/$token")({ component: Ticket });

function Ticket() {
  const { token } = Route.useParams();
  const data = useQuery(api.tickets.getByAccessToken, { accessToken: token });
  const isLoading = data === undefined;
  const isNotFound = data === null;

  if (isLoading) return <CenteredMessage className="min-h-svh">Loading…</CenteredMessage>;
  if (isNotFound) return notFound();

  const { registration, event, org, checkInToken, checkedInAt } = data;
  const isCancelled = registration.status === "cancelled";
  const isCheckedIn = checkedInAt !== null;

  return (
    <div className="mx-auto flex min-h-svh max-w-md flex-col px-6 py-10">
      <Brand to="/home" className="mb-8" />
      <Card>
        <CardContent className="py-8">
          <Stack gap={6} className="items-center text-center">
            <Stack gap={1}>
              <Muted>{org.name}</Muted>
              <PageTitle>{event.name}</PageTitle>
              <Muted>{formatEventDates(event.startDate, event.endDate)}</Muted>
              {event.location ? <Muted>{event.location}</Muted> : null}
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
              <Muted>{registration.attendeeEmail}</Muted>
            </Stack>

            {!isCancelled && !isCheckedIn ? (
              <Muted>Show this QR code at the door to check in.</Muted>
            ) : null}
          </Stack>
        </CardContent>
      </Card>
    </div>
  );
}

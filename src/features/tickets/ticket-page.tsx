import { useCallback, useEffect, useState } from "react";
import { notFound } from "@tanstack/react-router";
import { useConvex } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { OrgBrand } from "@/components/org-brand";
import { EntityAvatar } from "@/components/entity-avatar";
import { QrCode } from "@/features/tickets/qr-code";
import { TicketSkeleton } from "@/components/public/public-page-skeletons";
import { formatDateTime, formatEventDates } from "@/lib/format";
import { buildAllDayEventIcs, downloadIcs, icsFilename } from "@/features/tickets/ics";

const QR_REFRESH_BUFFER_MS = 250;
const QR_RETRY_DELAY_MS = 5_000;

function RollingTicketQr({ accessToken }: { accessToken: string }) {
  const convex = useConvex();
  const [payload, setPayload] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const refresh = useCallback(
    async (isCurrent: () => boolean): Promise<number | null> => {
      try {
        const next = await convex.query(api.tickets.issueRollingQrPayload, { accessToken });

        if (!isCurrent()) return null;
        setError(false);
        setPayload(next.payload);

        if (next.payload === null || next.expiresAt === null) return null;

        return Math.max(1_000, next.expiresAt - next.serverTime + QR_REFRESH_BUFFER_MS);
      } catch {
        if (!isCurrent()) return null;
        setError(true);
        setPayload(null);

        return QR_RETRY_DELAY_MS;
      }
    },
    [accessToken, convex],
  );

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function scheduleNextRefresh() {
      const delay = await refresh(() => active);

      if (!active || delay === null) return;
      timer = setTimeout(() => void scheduleNextRefresh(), delay);
    }

    void scheduleNextRefresh();

    return () => {
      active = false;

      if (timer) clearTimeout(timer);
    };
  }, [refresh]);

  if (payload) return <QrCode value={payload} />;

  return (
    <Stack gap={2} className="items-center">
      <div className="size-[220px] animate-pulse rounded-lg bg-muted" />
      {error ? <Text variant="muted">Could not refresh QR code. Retrying...</Text> : null}
    </Stack>
  );
}

export function TicketPage({ token }: { token: string }) {
  const { data } = useQuery(convexQuery(api.tickets.getByAccessToken, { accessToken: token }));

  const isLoading = data === undefined;
  const isNotFound = data === null;

  if (isLoading) return <TicketSkeleton />;

  if (isNotFound) throw notFound();

  const { registration, event, org, checkedInAt, badgeReprint } = data;
  const isCheckedIn = checkedInAt !== null;
  const canAddToCalendar = event.startDate != null;

  function handleAddToCalendar() {
    if (event.startDate == null) return;

    const ics = buildAllDayEventIcs({
      uid: `ticket-${token}@lectern`,
      title: event.name,
      startDate: event.startDate,
      endDate: event.endDate,
      location: event.location,
      description: window.location.href,
    });

    downloadIcs(ics, icsFilename(event.name));
  }

  return (
    <Container size="md" className="flex min-h-svh flex-col">
      <OrgBrand org={org} className="mb-8" />
      <Card>
        <CardContent className="py-8">
          <Stack gap={6} className="items-center text-center">
            <Stack gap={1} className="items-center">
              <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} className="size-8" />
              <Text variant="muted">{org.name}</Text>
              <Text variant="title">{event.name}</Text>
              <Text variant="muted">{formatEventDates(event.startDate, event.endDate)}</Text>
              {event.location ? <Text variant="muted">{event.location}</Text> : null}
            </Stack>

            {isCheckedIn ? <Badge>Checked in</Badge> : <RollingTicketQr accessToken={token} />}

            {badgeReprint ? (
              <Text variant="muted">
                Badge reprinted {badgeReprint.count}× ·{" "}
                {formatDateTime(badgeReprint.lastReprintedAt, org.timeZone)}
              </Text>
            ) : null}

            <Stack gap={0}>
              <span className="font-medium">{registration.attendeeName}</span>
              <Text variant="muted">{registration.attendeeEmail}</Text>
            </Stack>

            {!isCheckedIn ? (
              <Text variant="muted">Show this QR code at the door to check in.</Text>
            ) : null}

            {canAddToCalendar ? (
              <Button type="button" variant="outline" onClick={handleAddToCalendar}>
                Add to calendar
              </Button>
            ) : null}
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
}

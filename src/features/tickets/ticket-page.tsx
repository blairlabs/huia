import { PendingLabel } from "@/components/pending-label";
import { useEffect, useState } from "react";
import { notFound } from "@tanstack/react-router";
import { useConvex, useAction } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { toast, toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { OrgBrand } from "@/components/org-brand";
import { QRCode } from "@/components/qr-code";
import { TicketSkeleton } from "@/components/public/public-page-skeletons";
import { formatEventDates } from "@/lib/format";
import { buildAllDayEventIcs, downloadIcs, icsFilename } from "@/features/tickets/ics";
import {
  initialRollingQrState,
  transitionRollingQr,
  type RollingQrState,
  type RollingQrTransition,
} from "@/features/tickets/rolling-qr";

function RollingTicketQr({ accessToken }: { accessToken: string }) {
  const convex = useConvex();
  const [qr, setQr] = useState<RollingQrState>(initialRollingQrState);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function loadTransition(): Promise<RollingQrTransition> {
      try {
        const issued = await convex.query(api.tickets.issueRollingQrPayload, { accessToken });

        return transitionRollingQr({
          type: "payload-received",
          payload: issued.payload,
          expiresAt: issued.expiresAt,
          serverTime: issued.serverTime,
        });
      } catch {
        return transitionRollingQr({ type: "refresh-failed" });
      }
    }

    async function refresh() {
      const transition = await loadTransition();

      if (!active) return;
      setQr(transition.state);

      for (const effect of transition.effects ?? []) {
        timer = setTimeout(() => void refresh(), effect.delayMs);
      }
    }

    void refresh();

    return () => {
      active = false;

      if (timer) clearTimeout(timer);
    };
  }, [accessToken, convex]);

  if (qr.kind === "ready")
    return <QRCode aria-label="Ticket QR code" value={qr.payload} size={220} />;

  return (
    <Stack gap={2} className="items-center">
      <div className="size-[220px] animate-pulse rounded-xl bg-muted" />
      {qr.kind === "refresh-error-retrying" ? (
        <Text variant="muted">Could not refresh QR code. Retrying...</Text>
      ) : null}
    </Stack>
  );
}

export function TicketPage({ token }: { token: string }) {
  const { data } = useQuery(convexQuery(api.tickets.getByAccessToken, { accessToken: token }));
  const resendConfirmation = useAction(api.tickets.resendConfirmation);
  const [resending, setResending] = useState(false);

  const isLoading = data === undefined;
  const isNotFound = data === null;

  if (isLoading) return <TicketSkeleton />;

  if (isNotFound) throw notFound();

  const { registration, event, org, checkedInAt } = data;
  const isCheckedIn = checkedInAt !== null;
  const canAddToCalendar = event.startDate != null;

  async function handleResend() {
    if (resending) return;

    setResending(true);

    try {
      const result = await resendConfirmation({ accessToken: token });

      if (result.status === "sent") {
        toast.success(`We've emailed your ticket to ${registration.attendeeEmail}.`);
      } else if (result.status === "skipped") {
        toast.warning("Email delivery is not configured, so we could not send your ticket.");
      } else {
        toast.error("We could not find the details for this ticket.");
      }
    } catch (err) {
      toastError(err, "Could not email your ticket");
    } finally {
      setResending(false);
    }
  }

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
        <CardPanel className="py-8">
          <Stack gap={6} className="items-center text-center">
            <Stack gap={1} className="items-center">
              <Text variant="title">{event.name}</Text>
              <Text variant="muted">{formatEventDates(event.startDate, event.endDate)}</Text>
              {event.location ? <Text variant="muted">{event.location}</Text> : null}
            </Stack>

            {isCheckedIn ? (
              <span className="inline-flex transition-[opacity,scale] duration-250 ease-out starting:scale-95 starting:opacity-0 motion-reduce:starting:scale-100">
                <Badge
                  variant="success"
                  className="animate-toast-success-odd motion-reduce:animate-none"
                >
                  Checked in
                </Badge>
              </span>
            ) : (
              <Stack gap={3} className="items-center">
                <RollingTicketQr accessToken={token} />
                <Text variant="caption">Show this QR code at the door to check in.</Text>
              </Stack>
            )}

            <Stack gap={0}>
              <span className="font-medium">{registration.attendeeName}</span>
              <Text variant="muted">{registration.attendeeEmail}</Text>
            </Stack>

            <Row gap={2} className="w-full flex-col justify-center sm:flex-row">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={resending}
                onClick={() => void handleResend()}
              >
                <PendingLabel
                  pending={resending}
                  label="Email me my ticket again"
                  pendingLabel="Emailing…"
                />
              </Button>

              {canAddToCalendar ? (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={handleAddToCalendar}
                >
                  Add to calendar
                </Button>
              ) : null}
            </Row>
          </Stack>
        </CardPanel>
      </Card>
    </Container>
  );
}

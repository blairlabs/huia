import { useEffect, useReducer, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { CheckBadge } from "@/components/check-badge";
import { Container, Stack } from "@/components/layout";
import { PublicBreadcrumb } from "@/components/public/public-breadcrumbs";
import { PublicCoverLayout } from "@/components/public/public-cover-layout";
import { Text } from "@/components/text";
import { TiltCard } from "@/components/tilt-card";
import { SuccessSkeleton } from "@/components/public/public-page-skeletons";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { formatEventDates } from "@/lib/format";
import { clearCheckoutAttempt } from "@/features/registration/checkout-attempt";
import {
  initialPaymentResultState,
  isCompletedPaymentOutcome,
  reducePaymentResult,
  type SettledPaymentOutcome,
} from "@/features/registration/payment-result";
import { publicEventQuery, type PublicEvent } from "@/features/public-event/use-public-event";
import { AddToCalendarButton } from "@/features/tickets/add-to-calendar-button";

function StatusHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap={1} className="items-center">
      <Text variant="title">{title}</Text>
      <Text variant="muted" className="text-pretty">
        {children}
      </Text>
    </Stack>
  );
}

function EventSummary({ event }: { event: PublicEvent["event"] }) {
  return (
    <dl className="grid w-full grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl bg-muted px-4 py-3 text-left text-sm">
      <dt className="text-muted-foreground">Event</dt>
      <dd className="truncate font-medium">{event.name}</dd>
      <dt className="text-muted-foreground">When</dt>
      <dd>{formatEventDates(event)}</dd>
      {event.location ? (
        <>
          <dt className="text-muted-foreground">Where</dt>
          <dd>{event.location}</dd>
        </>
      ) : null}
    </dl>
  );
}

function PaymentStatusContent({
  outcome,
  event,
}: {
  outcome: SettledPaymentOutcome;
  event: PublicEvent["event"] | null;
}) {
  switch (outcome.kind) {
    case "completed-with-token":
      return (
        <>
          <CheckBadge className="size-12" animate />
          <StatusHeading title="You're registered!">
            Payment received. Your ticket is ready and a confirmation email is on its way.
          </StatusHeading>
          {event ? <EventSummary event={event} /> : null}
        </>
      );
    case "completed-emailed":
      return (
        <>
          <CheckBadge className="size-12" animate />
          <StatusHeading title="You're registered!">
            Your confirmation email has the link to your ticket. Open it any time to see your QR
            code for check-in.
          </StatusHeading>
        </>
      );
    case "failed":
      return (
        <StatusHeading title="We couldn't confirm this payment">
          If you were charged, contact the organisation with your payment details.
        </StatusHeading>
      );
    case "refunded":
      return (
        <StatusHeading title="This event is full">
          It filled up before your payment finished, so we're refunding you in full. It can take
          5–10 days to reach your account.
        </StatusHeading>
      );
    case "pending":
      return (
        <>
          <Spinner className="size-12 text-muted-foreground" />
          <StatusHeading title="Payment received">Finalising your ticket...</StatusHeading>
        </>
      );
  }
}

function PaymentStatusActions({
  outcome,
  eventSlug,
  data,
}: {
  outcome: SettledPaymentOutcome;
  eventSlug: string;
  data: PublicEvent | null;
}) {
  if (outcome.kind === "pending") return null;

  if (outcome.kind === "completed-with-token") {
    return (
      <Stack gap={2}>
        <Button size="lg" render={<Link to="/t/$token" params={{ token: outcome.accessToken }} />}>
          View your ticket
        </Button>
        {data ? (
          <AddToCalendarButton
            accessToken={outcome.accessToken}
            event={data.event}
            timeZone={data.org.timeZone}
            variant="outline"
          />
        ) : null}
      </Stack>
    );
  }

  if (data === null) return null;

  return (
    <Button
      size="lg"
      variant="outline"
      render={<Link to="/events/$event" params={{ event: eventSlug }} />}
    >
      Back to event
    </Button>
  );
}

export function RegistrationSuccessPage({
  event,
  stripeSessionId,
}: {
  event: string;
  stripeSessionId: string | undefined;
}) {
  return (
    <PaymentResultView
      key={stripeSessionId ?? "missing-reference"}
      event={event}
      stripeSessionId={stripeSessionId}
    />
  );
}

function PaymentResultView({
  event,
  stripeSessionId,
}: {
  event: string;
  stripeSessionId: string | undefined;
}) {
  const { data: publicEvent } = useQuery(publicEventQuery(event));

  const { data: status } = useQuery(
    convexQuery(
      api.checkouts.lifecycle.statusBySession,
      stripeSessionId ? { stripeSessionId } : "skip",
    ),
  );

  const [payment, dispatch] = useReducer(
    reducePaymentResult,
    stripeSessionId !== undefined,
    initialPaymentResultState,
  );

  const { outcome } = payment;
  const registered = isCompletedPaymentOutcome(outcome);

  useEffect(() => {
    if (registered) clearCheckoutAttempt(event);
  }, [registered, event]);

  useEffect(() => {
    if (status === undefined) return;

    dispatch({ type: "status-received", status });
  }, [status]);

  useEffect(() => {
    if (stripeSessionId === undefined) return;

    const timer = window.setTimeout(() => dispatch({ type: "timed-out" }), 60_000);

    return () => window.clearTimeout(timer);
  }, [stripeSessionId]);

  if (outcome.kind === "missing-reference") {
    return (
      <Container size="md" className="flex min-h-svh flex-col justify-center">
        <Text variant="muted">Missing payment reference.</Text>
      </Container>
    );
  }

  if (outcome.kind === "loading" || publicEvent === undefined) return <SuccessSkeleton />;

  const content = (
    <Container size="md" className="pt-10 pb-24 sm:pt-16">
      <Stack gap={6}>
        <div className="public-enter">
          <TiltCard className="rounded-2xl">
            <Card>
              <CardPanel className="py-10">
                <Stack
                  key={outcome.kind}
                  gap={6}
                  className="items-center text-center transition-[opacity,translate] duration-300 ease-out starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0"
                >
                  <PaymentStatusContent outcome={outcome} event={publicEvent?.event ?? null} />
                </Stack>
              </CardPanel>
            </Card>
          </TiltCard>
        </div>
        <div key={outcome.kind} className="public-enter [--enter-delay:180ms]">
          <PaymentStatusActions outcome={outcome} eventSlug={event} data={publicEvent} />
        </div>
      </Stack>
    </Container>
  );

  if (publicEvent === null) return <div className="min-h-svh">{content}</div>;

  return (
    <PublicCoverLayout
      org={publicEvent.org}
      cover="tall"
      breadcrumb={
        <PublicBreadcrumb
          org={publicEvent.org}
          event={{ name: publicEvent.event.name, slug: event }}
          page="Registration"
        />
      }
    >
      {content}
    </PublicCoverLayout>
  );
}

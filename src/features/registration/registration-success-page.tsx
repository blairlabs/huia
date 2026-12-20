import { useEffect, useReducer, useState } from "react";
import type { ReactNode } from "react";
import { Result } from "effect";
import { Link } from "@tanstack/react-router";
import { useAction } from "convex/react";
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
import { reportUnexpectedError } from "@/lib/error-tracking";
import { formatEventDates } from "@/lib/format";
import { clearCheckoutAttempt } from "@/features/registration/checkout-attempt";
import {
  initialPaymentResultState,
  isCompletedPaymentOutcome,
  reducePaymentResult,
} from "@/features/registration/payment-result";
import type { SettledPaymentOutcome } from "@/features/registration/payment-result";
import {
  createFirstFailureReporter,
  requestPaymentReconciliation,
} from "@/features/registration/payment-reconciliation";
import { publicEventQuery } from "@/features/public-event/use-public-event";
import type { PublicEvent } from "@/features/public-event/use-public-event";
import { AddToCalendarMenu } from "@/components/add-to-calendar-menu";
import { ticketCalendarUid } from "@/shared/event-ics";
import { casesHandled } from "@/shared/defects";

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

function EventSummary({ event, timeZone }: { event: PublicEvent["event"]; timeZone: string }) {
  return (
    <dl className="grid w-full grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl bg-muted px-4 py-3 text-left text-sm">
      <dt className="text-muted-foreground">Event</dt>
      <dd className="truncate font-medium">{event.name}</dd>
      <dt className="text-muted-foreground">When</dt>
      <dd>{formatEventDates(event, timeZone)}</dd>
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
  timeZone,
}: {
  outcome: SettledPaymentOutcome;
  event: PublicEvent["event"] | null;
  timeZone: string | null;
}) {
  switch (outcome.kind) {
    case "completed-with-token":
      return (
        <>
          <CheckBadge className="size-12" animate />
          <StatusHeading title="You're registered!">
            Payment received. Your ticket is ready and a confirmation email is on its way.
          </StatusHeading>
          {event && timeZone ? <EventSummary event={event} timeZone={timeZone} /> : null}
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
    case "unavailable":
      return (
        <StatusHeading title="Payment received, but your ticket could not be issued">
          Contact the organisation with your payment details.
        </StatusHeading>
      );
    case "failed":
      return (
        <StatusHeading title="We couldn't confirm this payment">
          If you were charged, contact the organisation with your payment details.
        </StatusHeading>
      );
    case "refunded":
      return (
        <StatusHeading title="Your payment is being refunded">
          We couldn't issue a ticket, so we're refunding your payment in full. It can take 5–10 days
          to reach your account.
        </StatusHeading>
      );
    case "refund-failed":
      return (
        <StatusHeading title="Your refund needs attention">
          We couldn't complete your refund. Contact the organisation with your payment details.
        </StatusHeading>
      );
    case "pending":
      return (
        <>
          <Spinner className="size-12 text-muted-foreground" />
          <StatusHeading title="We’re still confirming your payment">
            Your ticket will be emailed once your registration is confirmed.
          </StatusHeading>
        </>
      );
    default:
      return casesHandled(outcome);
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
          <AddToCalendarMenu
            uid={ticketCalendarUid(outcome.accessToken)}
            icsPath={`/t/${outcome.accessToken}`}
            linkPath={`/events/${eventSlug}`}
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

/** Payment return page that reconciles a Stripe Checkout session into a ticket or status message, clears the saved checkout attempt once payment completes and shows missing-reference when the session id is absent. */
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

function usePaymentResult(event: string, stripeSessionId: string | undefined) {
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

  const reconcilePayment = useAction(api.checkouts.actions.reconcilePayment);
  const [checking, setChecking] = useState(false);
  const [automaticChecksFinished, setAutomaticChecksFinished] = useState(false);

  const registered = isCompletedPaymentOutcome(payment.outcome);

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

  const needsReconciliation =
    payment.outcome.kind === "pending" &&
    (payment.timedOut || status?.status === "expired" || status?.status === "not_found");

  async function checkPaymentStatus() {
    if (!stripeSessionId) return;
    setChecking(true);

    const reconciled = await requestPaymentReconciliation(() =>
      reconcilePayment({ stripeSessionId }),
    );

    if (Result.isFailure(reconciled)) {
      reportUnexpectedError(reconciled.failure.cause);
      dispatch({ type: "reconciled", outcome: "pending" });
    } else {
      dispatch({ type: "reconciled", outcome: reconciled.success });
    }

    setChecking(false);
  }

  useEffect(() => {
    if (!needsReconciliation || !stripeSessionId) return;
    const sessionId = stripeSessionId;
    let active = true;
    const deadline = Date.now() + 5 * 60_000;
    const reportFirstFailure = createFirstFailureReporter(reportUnexpectedError);

    async function reconcile() {
      if (!active || document.visibilityState !== "visible") return;

      if (Date.now() >= deadline) {
        setAutomaticChecksFinished(true);

        return;
      }

      const reconciled = await requestPaymentReconciliation(() =>
        reconcilePayment({ stripeSessionId: sessionId }),
      );

      if (!active) return;

      if (Result.isFailure(reconciled)) {
        reportFirstFailure(reconciled.failure);

        return;
      }

      dispatch({ type: "reconciled", outcome: reconciled.success });
    }

    void reconcile();
    const timer = window.setInterval(() => void reconcile(), 15_000);
    const onVisibilityChange = () => void reconcile();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [needsReconciliation, stripeSessionId, reconcilePayment]);

  return {
    outcome: payment.outcome,
    status,
    checking,
    automaticChecksFinished,
    checkPaymentStatus,
  };
}

function PaymentResultView({
  event,
  stripeSessionId,
}: {
  event: string;
  stripeSessionId: string | undefined;
}) {
  const { data: publicEvent } = useQuery(publicEventQuery(event));

  const { outcome, status, checking, automaticChecksFinished, checkPaymentStatus } =
    usePaymentResult(event, stripeSessionId);

  const contactEmail =
    publicEvent?.event.contactEmail ??
    (status && "contactEmail" in status ? status.contactEmail : undefined);

  if (outcome.kind === "missing-reference") {
    return (
      <Container size="md" className="relative flex min-h-svh flex-col justify-center">
        <Text variant="muted">Missing payment reference.</Text>
      </Container>
    );
  }

  if (outcome.kind === "loading" || publicEvent === undefined) return <SuccessSkeleton />;

  const content = (
    <Container size="md" className="relative pt-10 pb-24 sm:pt-16">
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
                  <PaymentStatusContent
                    outcome={outcome}
                    event={publicEvent?.event ?? null}
                    timeZone={publicEvent?.org.timeZone ?? null}
                  />
                  {outcome.kind === "pending" && automaticChecksFinished ? (
                    <Button disabled={checking} onClick={() => void checkPaymentStatus()}>
                      Check payment status
                    </Button>
                  ) : null}
                  {(outcome.kind === "unavailable" || outcome.kind === "refund-failed") &&
                  contactEmail ? (
                    <a href={`mailto:${contactEmail}`}>Contact the organisation</a>
                  ) : null}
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

  if (publicEvent === null) return content;

  return (
    <PublicCoverLayout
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

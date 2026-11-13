import { useEffect, useReducer } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { OrgBrand } from "@/components/org-brand";
import { Container, Stack } from "@/components/layout";
import { PublicPage } from "@/components/public/public-page";
import { Text } from "@/components/text";
import { SuccessSkeleton } from "@/components/public/public-page-skeletons";
import { Button } from "@/components/ui/button";
import { Card, CardPanel } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { clearCheckoutAttempt } from "@/features/registration/checkout-attempt";
import {
  initialPaymentResultState,
  isCompletedPaymentOutcome,
  reducePaymentResult,
  type SettledPaymentOutcome,
} from "@/features/registration/payment-result";
import { publicEventQuery } from "@/features/public-event/use-public-event";

function PaymentStatusContent({
  outcome,
  onBack,
}: {
  outcome: SettledPaymentOutcome;
  onBack: () => void;
}) {
  switch (outcome.kind) {
    case "completed-with-token":
      return (
        <>
          <Stack gap={1} className="items-center">
            <Text variant="title">You're registered!</Text>
            <Text variant="muted">
              Payment received. Your ticket is ready and a confirmation email is on its way.
            </Text>
          </Stack>
          <Button render={<Link to="/t/$token" params={{ token: outcome.accessToken }} />}>
            View your ticket
          </Button>
        </>
      );
    case "completed-emailed":
      return (
        <>
          <Stack gap={1} className="items-center">
            <Text variant="title">You're registered!</Text>
            <Text variant="muted">
              Your confirmation email has the link to your ticket. Open it any time to see your QR
              code for check-in.
            </Text>
          </Stack>
          <Button variant="outline" onClick={onBack}>
            Back to event
          </Button>
        </>
      );
    case "failed":
      return (
        <>
          <Stack gap={1} className="items-center">
            <Text variant="title">We couldn't confirm this payment</Text>
            <Text variant="muted">
              If you were charged, contact the organisation with your payment details.
            </Text>
          </Stack>
          <Button variant="outline" onClick={onBack}>
            Back to event
          </Button>
        </>
      );
    case "refunded":
      return (
        <>
          <Stack gap={1} className="items-center">
            <Text variant="title">This event is full</Text>
            <Text variant="muted">
              It filled up before your payment finished, so we're refunding you in full. It can take
              5–10 days to reach your account.
            </Text>
          </Stack>
          <Button variant="outline" onClick={onBack}>
            Back to event
          </Button>
        </>
      );
    case "pending":
      return (
        <>
          <div className="size-8 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground" />
          <Stack gap={1} className="items-center">
            <Text variant="title">Payment received</Text>
            <Text variant="muted">Finalising your ticket...</Text>
          </Stack>
        </>
      );
  }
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
  const navigate = useNavigate();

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

  const org = publicEvent?.org ?? null;

  return (
    <PublicPage org={org}>
      <Container size="md" className="flex min-h-svh flex-col">
        {org ? <OrgBrand org={org} className="mb-8" /> : null}
        <Card>
          <CardPanel className="py-10">
            <Stack gap={6} className="items-center text-center">
              <Stack
                key={outcome.kind}
                gap={6}
                className="items-center transition-[opacity,translate] duration-300 ease-out starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0"
              >
                <PaymentStatusContent
                  outcome={outcome}
                  onBack={() => navigate({ to: "/events/$event", params: { event } })}
                />
              </Stack>
            </Stack>
          </CardPanel>
        </Card>
      </Container>
    </PublicPage>
  );
}

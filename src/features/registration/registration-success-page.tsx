import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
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
import { publicEventQuery } from "@/features/public-event/use-public-event";

type CheckoutStatus = FunctionReturnType<typeof api.checkouts.lifecycle.statusBySession>;

type PaymentState = "completed" | "emailed" | "failed" | "pending" | "refunded";

type BooleanKey = "true" | "false";

const completedStateByAccessToken = {
  true: "completed",
  false: "emailed",
} satisfies Record<BooleanKey, PaymentState>;

const pendingStateByTimeout = {
  true: "failed",
  false: "pending",
} satisfies Record<BooleanKey, PaymentState>;

const paymentStateByStatus = {
  completed: (status) =>
    "accessToken" in status && status.accessToken !== undefined
      ? completedStateByAccessToken.true
      : completedStateByAccessToken.false,
  expired: () => "failed",
  not_found: () => "failed",
  pending: (_status, timedOut) =>
    timedOut ? pendingStateByTimeout.true : pendingStateByTimeout.false,
  refunded: () => "refunded",
} satisfies Record<
  CheckoutStatus["status"],
  (status: CheckoutStatus, timedOut: boolean) => PaymentState
>;

function getPaymentState(status: CheckoutStatus, timedOut: boolean): PaymentState {
  return paymentStateByStatus[status.status](status, timedOut);
}

function ticketToken(status: CheckoutStatus): string | undefined {
  if (status.status !== "completed") return undefined;

  return "accessToken" in status ? status.accessToken : undefined;
}

function PaymentStatusContent({
  state,
  accessToken,
  onBack,
}: {
  state: PaymentState;
  accessToken?: string;
  onBack: () => void;
}) {
  const content = {
    completed: (
      <>
        <Stack gap={1} className="items-center">
          <Text variant="title">You're registered!</Text>
          <Text variant="muted">
            Payment received. Your ticket is ready and a confirmation email is on its way.
          </Text>
        </Stack>
        <Button render={<Link to="/t/$token" params={{ token: accessToken ?? "" }} />}>
          View your ticket
        </Button>
      </>
    ),
    emailed: (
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
    ),
    failed: (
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
    ),
    refunded: (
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
    ),
    pending: (
      <>
        <div className="size-8 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground" />
        <Stack gap={1} className="items-center">
          <Text variant="title">Payment received</Text>
          <Text variant="muted">Finalising your ticket...</Text>
        </Stack>
      </>
    ),
  } satisfies Record<PaymentState, React.ReactNode>;

  return content[state];
}

export function RegistrationSuccessPage({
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

  const [timedOutSession, setTimedOutSession] = useState<string | null>(null);
  const timedOut = timedOutSession === stripeSessionId;
  const registered = status?.status === "completed";

  useEffect(() => {
    if (registered) clearCheckoutAttempt(event);
  }, [registered, event]);

  useEffect(() => {
    if (!stripeSessionId) return;
    const timer = window.setTimeout(() => setTimedOutSession(stripeSessionId), 60_000);

    return () => window.clearTimeout(timer);
  }, [stripeSessionId]);

  if (!stripeSessionId) {
    return (
      <Container size="md" className="flex min-h-svh flex-col justify-center">
        <Text variant="muted">Missing payment reference.</Text>
      </Container>
    );
  }

  if (status === undefined || publicEvent === undefined) return <SuccessSkeleton />;

  const state = getPaymentState(status, timedOut);
  const accessToken = ticketToken(status);
  const org = publicEvent?.org ?? null;

  return (
    <PublicPage org={org}>
      <Container size="md" className="flex min-h-svh flex-col">
        {org ? <OrgBrand org={org} className="mb-8" /> : null}
        <Card>
          <CardPanel className="py-10">
            <Stack gap={6} className="items-center text-center">
              <Stack
                key={state}
                gap={6}
                className="items-center transition-[opacity,translate] duration-300 ease-out starting:translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0"
              >
                <PaymentStatusContent
                  state={state}
                  accessToken={accessToken}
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

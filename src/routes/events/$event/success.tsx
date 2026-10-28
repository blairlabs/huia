import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { FunctionReturnType } from "convex/server";
import { useQuery } from "convex/react";
import { z } from "zod";
import { OrgBrand } from "@/components/org-brand";
import { Container, Stack } from "@/components/layout";
import { PublicPage } from "@/components/public/public-page";
import { Text } from "@/components/text";
import { SuccessSkeleton } from "@/components/public/skeletons";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { clearCheckoutAttempt } from "@/lib/checkout-attempt";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  cs: z.string().optional(),
});

export const Route = createFileRoute("/events/$event/success")({
  validateSearch: searchSchema,
  component: Success,
});

type CheckoutStatus = FunctionReturnType<typeof api.checkouts.statusBySession>;
type PaymentState = "completed" | "failed" | "pending";
type BooleanKey = "true" | "false";

const completedStateByAccessToken = {
  true: "completed",
  false: "pending",
} satisfies Record<BooleanKey, PaymentState>;

const pendingStateByTimeout = {
  true: "failed",
  false: "pending",
} satisfies Record<BooleanKey, PaymentState>;

const paymentStateByStatus = {
  completed: (status) =>
    completedStateByAccessToken[
      String("accessToken" in status && status.accessToken !== undefined) as BooleanKey
    ],
  expired: () => "failed",
  not_found: () => "failed",
  pending: (_status, timedOut) => pendingStateByTimeout[String(timedOut) as BooleanKey],
} satisfies Record<
  CheckoutStatus["status"],
  (status: CheckoutStatus, timedOut: boolean) => PaymentState
>;

function getPaymentState(status: CheckoutStatus, timedOut: boolean): PaymentState {
  return paymentStateByStatus[status.status](status, timedOut);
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
        <Link
          to="/t/$token"
          params={{ token: accessToken ?? "" }}
          className={cn(buttonVariants({ size: "lg" }))}
        >
          View your ticket
        </Link>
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

function Success() {
  const { event } = Route.useParams();
  const { cs: stripeSessionId } = Route.useSearch();
  const navigate = useNavigate();
  const publicEvent = useQuery(api.events.getPublic, { eventSlug: event });
  const status = useQuery(
    api.checkouts.statusBySession,
    stripeSessionId ? { stripeSessionId } : "skip",
  );
  const [timedOut, setTimedOut] = useState(false);
  const registered = status?.status === "completed";

  // The attempt produced a registration: the next one in this tab is new.
  useEffect(() => {
    if (registered) clearCheckoutAttempt(event);
  }, [registered, event]);

  useEffect(() => {
    if (!stripeSessionId) return;
    // Each session starts fresh: reset any prior timeout so switching the `cs`
    // param doesn't immediately render the new session as timed out.
    setTimedOut(false);
    const timer = window.setTimeout(() => setTimedOut(true), 60_000);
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
  const accessToken = status.status === "completed" ? status.accessToken : undefined;
  const org = publicEvent?.org ?? null;

  return (
    <PublicPage org={org}>
      <Container size="md" className="flex min-h-svh flex-col">
        {org ? <OrgBrand org={org} className="mb-8" /> : null}
        <Card>
          <CardContent className="py-10">
            <Stack gap={6} className="items-center text-center">
              <PaymentStatusContent
                state={state}
                accessToken={accessToken}
                onBack={() => navigate({ to: "/events/$event", params: { event } })}
              />
            </Stack>
          </CardContent>
        </Card>
      </Container>
    </PublicPage>
  );
}

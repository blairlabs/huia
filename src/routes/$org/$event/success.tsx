import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { z } from "zod";
import { Brand } from "@/components/brand";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { SuccessSkeleton } from "@/components/public/skeletons";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  cs: z.string().optional(),
});

export const Route = createFileRoute("/$org/$event/success")({
  validateSearch: searchSchema,
  component: Success,
});

function Success() {
  const { cs: stripeSessionId } = Route.useSearch();
  const navigate = useNavigate();
  const status = useQuery(
    api.checkouts.statusBySession,
    stripeSessionId ? { stripeSessionId } : "skip",
  );
  const [timedOut, setTimedOut] = useState(false);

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

  if (status === undefined) return <SuccessSkeleton />;

  const isPending = status.status === "pending";
  const isCompleted = status.status === "completed" && status.accessToken;
  const isFailed =
    status.status === "expired" || status.status === "not_found" || (timedOut && isPending);

  return (
    <Container size="md" className="flex min-h-svh flex-col">
      <Brand to="/home" className="mb-8" />
      <Card>
        <CardContent className="py-10">
          <Stack gap={6} className="items-center text-center">
            {isCompleted ? (
              <>
                <Stack gap={1} className="items-center">
                  <Text variant="title">You're registered!</Text>
                  <Text variant="muted">
                    Payment received. Your ticket is ready and a confirmation email is on its way.
                  </Text>
                </Stack>
                <Link
                  to="/t/$token"
                  params={{ token: status.accessToken! }}
                  className={cn(buttonVariants({ size: "lg" }))}
                >
                  View your ticket
                </Link>
              </>
            ) : isFailed ? (
              <>
                <Stack gap={1} className="items-center">
                  <Text variant="title">We couldn't confirm this payment</Text>
                  <Text variant="muted">
                    If you were charged, contact the event organiser with your payment details.
                  </Text>
                </Stack>
                <Button variant="outline" onClick={() => navigate({ to: ".." })}>
                  Back to event
                </Button>
              </>
            ) : (
              <>
                <div className="size-8 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground" />
                <Stack gap={1} className="items-center">
                  <Text variant="title">Payment received</Text>
                  <Text variant="muted">Finalising your ticket…</Text>
                </Stack>
              </>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
}

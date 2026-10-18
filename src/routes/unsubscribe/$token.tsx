import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Skeleton } from "@/components/ui/skeleton";
import { toastError } from "@/lib/toast";
import { toast } from "sonner";

export const Route = createFileRoute("/unsubscribe/$token")({ component: Unsubscribe });

function Unsubscribe() {
  const { token } = Route.useParams();
  const data = useQuery(api.unsubscribe.getByToken, { token });
  const setUnsubscribed = useMutation(api.unsubscribe.setUnsubscribed);
  const [pending, setPending] = useState(false);

  if (data === undefined) {
    return (
      <Container size="md" className="flex min-h-svh flex-col justify-center">
        <Skeleton className="h-48 w-full" />
      </Container>
    );
  }
  if (data === null) throw notFound();

  const { participantName, eventName, orgName, unsubscribed } = data;

  async function toggle(next: boolean) {
    setPending(true);
    try {
      await setUnsubscribed({ token, unsubscribed: next });
      toast.success(next ? "You've been unsubscribed" : "You're subscribed again");
    } catch (err) {
      toastError(err, "Something went wrong");
    } finally {
      setPending(false);
    }
  }

  return (
    <Container size="md" className="flex min-h-svh flex-col justify-center">
      <Card>
        <CardContent className="py-8">
          <Stack gap={6}>
            <Stack gap={1}>
              <Text variant="muted">{orgName}</Text>
              <Text variant="title">Email preferences</Text>
            </Stack>

            {unsubscribed ? (
              <Stack gap={4}>
                <Text variant="muted">
                  Hi {participantName}, you&apos;re unsubscribed from emails about{" "}
                  <strong>{eventName}</strong>. You&apos;re still registered for the event — this
                  only affects email.
                </Text>
                <Button className="w-fit" disabled={pending} onClick={() => void toggle(false)}>
                  {pending ? "Saving…" : "Resubscribe"}
                </Button>
              </Stack>
            ) : (
              <Stack gap={4}>
                <Text variant="muted">
                  Hi {participantName}, you&apos;re currently receiving emails about{" "}
                  <strong>{eventName}</strong>. Unsubscribing won&apos;t remove you from the event.
                </Text>
                <Button
                  variant="outline"
                  className="w-fit"
                  disabled={pending}
                  onClick={() => void toggle(true)}
                >
                  {pending ? "Saving…" : "Unsubscribe"}
                </Button>
              </Stack>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Container>
  );
}

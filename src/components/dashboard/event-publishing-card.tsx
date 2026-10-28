import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { nextEventStatuses, type EventStatus } from "@/convex/lib/eventStatus";
import { eventStatusLabel } from "@/lib/event-status";
import { toastError } from "@/lib/toast";

export function EventPublishingCard({
  eventId,
  isAdmin,
  status,
}: {
  eventId: Id<"events">;
  isAdmin: boolean;
  status: EventStatus;
}) {
  const setStatus = useMutation(api.events.setStatus);
  const [nextStatus, setNextStatus] = useState<EventStatus>(status);
  const [syncedFrom, setSyncedFrom] = useState({ status, eventId });

  if (syncedFrom.status !== status || syncedFrom.eventId !== eventId) {
    setSyncedFrom({ status, eventId });
    setNextStatus(status);
  }

  const [pending, setPending] = useState(false);
  const transitions = nextEventStatuses(status);
  const canChange = isAdmin && nextStatus !== status && transitions.includes(nextStatus);

  async function saveStatus() {
    if (!canChange || pending) return;
    setPending(true);

    try {
      await setStatus({ eventId, status: nextStatus });
      toast.success("Event status updated");
    } catch (err) {
      toastError(err, "Could not update event status");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lifecycle</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Stack gap={1}>
            <Label>Current status</Label>
            <Text>{eventStatusLabel(status)}</Text>
            <Text variant="muted">
              Draft events are private. Waitlist, accepting, and closed events are public.
            </Text>
          </Stack>

          <Row gap={2} className="items-end">
            <Stack gap={2} className="flex-1">
              <Label htmlFor="event-status">Move to</Label>
              <NativeSelect
                id="event-status"
                value={nextStatus}
                disabled={!isAdmin || pending}
                onChange={(e) => {
                  const next = transitions.find((transition) => transition === e.target.value);

                  if (next) setNextStatus(next);
                }}
                className="w-full max-w-xs"
              >
                <NativeSelectOption value={status}>{eventStatusLabel(status)}</NativeSelectOption>
                {transitions.map((transition) => (
                  <NativeSelectOption key={transition} value={transition}>
                    {eventStatusLabel(transition)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Stack>
            <Button onClick={() => void saveStatus()} disabled={!canChange || pending}>
              {pending ? "Updating…" : "Update status"}
            </Button>
          </Row>

          {status === "waitlist" ? (
            <Text variant="muted">Waitlist events can only move to accepting registrations.</Text>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

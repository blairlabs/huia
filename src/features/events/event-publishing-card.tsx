import { useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { nextEventStatuses, type EventStatus } from "@/shared/event-status";
import { eventStatusLabel } from "@/features/events/event-status";
import { EventPreviewLink } from "@/features/events/event-preview-link";
import { toastError } from "@/lib/toast";
import type { EventDoc } from "@/lib/convex-queries";

export function EventPublishingCard({ event, isAdmin }: { event: EventDoc; isAdmin: boolean }) {
  const setStatus = useMutation(api.events.setStatus);
  const [nextStatus, setNextStatus] = useState<EventStatus>(event.status);
  const [syncedFrom, setSyncedFrom] = useState({ status: event.status, eventId: event._id });
  const eventId = event._id;
  const status = event.status;

  if (syncedFrom.status !== status || syncedFrom.eventId !== eventId) {
    setSyncedFrom({ status, eventId });
    setNextStatus(status);
  }

  const [pending, setPending] = useState(false);
  const transitions = nextEventStatuses(status);

  const statusOptions = [status, ...transitions].map((value) => ({
    value,
    label: eventStatusLabel(value),
  }));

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
        <Stack gap={2}>
          <Label htmlFor="event-status">Status</Label>
          <Row gap={2}>
            <Select
              items={statusOptions}
              value={nextStatus}
              disabled={!isAdmin || pending}
              onValueChange={(value) => {
                const next = statusOptions.find((option) => option.value === value);

                if (next) setNextStatus(next.value);
              }}
            >
              <SelectTrigger id="event-status" className="w-full max-w-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start">
                {statusOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={() => void saveStatus()} disabled={!canChange || pending}>
              {pending ? "Updating…" : "Update status"}
            </Button>
          </Row>
          <Text variant="muted">
            Draft events are private. Waitlist, accepting, and closed events are public.
          </Text>
          {status === "waitlist" ? (
            <Text variant="muted">Waitlist events can only move to accepting registrations.</Text>
          ) : null}
          {isAdmin && status === "draft" ? (
            <EventPreviewLink
              eventId={eventId}
              eventSlug={event.slug}
              previewToken={event.previewToken}
            />
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

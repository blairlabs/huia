import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { toastError } from "@/lib/toast";

export function EventPublishingCard({
  eventId,
  isOwner,
  isPublished,
  registrationOpen,
}: {
  eventId: Id<"events">;
  isOwner: boolean;
  isPublished: boolean;
  registrationOpen: boolean;
}) {
  const update = useMutation(api.events.update);
  const setPublished = useMutation(api.events.setPublished);

  async function togglePublished(next: boolean) {
    try {
      await setPublished({ eventId, published: next });
      toast.success(next ? "Event published" : "Event unpublished");
    } catch (err) {
      toastError(err, next ? "Could not publish event" : "Could not unpublish event");
    }
  }

  async function toggleRegistration(next: boolean) {
    try {
      await update({ eventId, registrationOpen: next });
    } catch (err) {
      toastError(err, next ? "Could not open registration" : "Could not close registration");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Publishing</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Row className="justify-between">
            <Stack gap={0}>
              <Label>Published</Label>
              <Text variant="muted">Make this event visible at its public URL.</Text>
            </Stack>
            <Switch checked={isPublished} onCheckedChange={togglePublished} disabled={!isOwner} />
          </Row>
          <Row className="justify-between">
            <Stack gap={0}>
              <Label>Registration open</Label>
              <Text variant="muted">Allow new participants to register.</Text>
            </Stack>
            <Switch checked={registrationOpen} onCheckedChange={toggleRegistration} />
          </Row>
        </Stack>
      </CardContent>
    </Card>
  );
}

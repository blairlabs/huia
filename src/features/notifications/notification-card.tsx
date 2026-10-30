import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { notificationEventLabel } from "@/shared/notification-events";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { Stack, Row } from "@/components/layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { toastError } from "@/lib/toast";
import {
  notificationChannelLabel,
  type NotificationRecord,
} from "@/features/notifications/notification-types";
import { NotificationVerificationDialog } from "@/features/notifications/notification-verification-dialog";

function eventSummary(notification: NotificationRecord): string {
  const count = notification.enabledEvents.length;

  if (count === 1) return notificationEventLabel(notification.enabledEvents[0]);

  return `${count} events`;
}

function eventTitle(notification: NotificationRecord): string {
  return notification.enabledEvents.map((kind) => notificationEventLabel(kind)).join(", ");
}

function DeliveryStatus({
  notification,
  timeZone,
}: {
  notification: NotificationRecord;
  timeZone: string;
}) {
  if (notification.lastError) {
    return (
      <Text variant="muted" className="text-destructive">
        {notification.lastAttemptAt
          ? `Last delivery attempt ${formatDateTime(notification.lastAttemptAt, timeZone)} failed: ${notification.lastError}`
          : `Last delivery failed: ${notification.lastError}`}
      </Text>
    );
  }

  if (notification.lastSuccessAt) {
    return (
      <Text variant="muted">
        Last delivered {formatDateTime(notification.lastSuccessAt, timeZone)}.
      </Text>
    );
  }

  return null;
}

export function NotificationCard({
  notification,
  timeZone,
  onEdit,
}: {
  notification: NotificationRecord;
  timeZone: string;
  onEdit: (notification: NotificationRecord) => void;
}) {
  const sendTest = useAction(api.notifications.manage.sendTest);
  const remove = useMutation(api.notifications.manage.remove);
  const [sendingTest, setSendingTest] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);

  const unverifiedEmailAddress =
    notification.connection.channel === "email" && notification.emailVerifiedAt === undefined
      ? notification.connection.address
      : null;

  const emailUnverified = unverifiedEmailAddress !== null;

  async function handleSendTest() {
    setSendingTest(true);

    try {
      await sendTest({ notificationId: notification._id });
      toast.success("Test message sent");
    } catch (err) {
      toastError(err, "Could not send the test message");
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <Row className="items-start justify-between gap-4 flex-wrap">
          <Stack gap={1}>
            <Row gap={2} className="items-center">
              <CardTitle>
                {notification.label ?? notificationChannelLabel(notification.connection.channel)}
              </CardTitle>
              {notification.label ? (
                <Badge variant="secondary">
                  {notificationChannelLabel(notification.connection.channel)}
                </Badge>
              ) : null}
            </Row>
            <CardDescription title={eventTitle(notification)}>
              {eventSummary(notification)}
            </CardDescription>
          </Stack>
          <Row gap={2} className="shrink-0 flex-wrap justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSendTest()}
              disabled={sendingTest || emailUnverified}
            >
              {sendingTest ? "Sending…" : "Send test"}
            </Button>
            {emailUnverified ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setVerifyOpen(true)}>
                Verify email
              </Button>
            ) : null}
            <Button type="button" variant="outline" size="sm" onClick={() => onEdit(notification)}>
              Edit
            </Button>
            <ActionConfirmationDialog
              title="Delete notification?"
              description="This stops all messages to this destination. This cannot be undone."
              confirmLabel="Delete notification"
              pendingLabel="Deleting…"
              errorLabel="Could not delete the Notification"
              confirmVariant="destructive"
              onConfirm={async () => {
                await remove({ notificationId: notification._id });
                toast.success("Notification deleted");
              }}
            >
              <Button type="button" variant="destructive" size="sm">
                Delete
              </Button>
            </ActionConfirmationDialog>
          </Row>
        </Row>
      </CardHeader>
      {notification.lastError || notification.lastSuccessAt || emailUnverified ? (
        <CardContent>
          <Stack gap={1}>
            {emailUnverified ? (
              <Text
                variant="muted"
                className={notification.emailVerificationError ? "text-destructive" : undefined}
              >
                {notification.emailVerificationError
                  ? `Could not send the verification email: ${notification.emailVerificationError}`
                  : `Verify ${unverifiedEmailAddress} before notifications are delivered.`}
              </Text>
            ) : null}
            <DeliveryStatus notification={notification} timeZone={timeZone} />
          </Stack>
        </CardContent>
      ) : null}
      {emailUnverified ? (
        <NotificationVerificationDialog
          open={verifyOpen}
          onOpenChange={setVerifyOpen}
          notification={notification}
        />
      ) : null}
    </Card>
  );
}

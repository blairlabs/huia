import { PendingLabel } from "@/components/pending-label";
import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import { notificationEventLabel } from "@/shared/notification-events";
import { notificationDeliveryHealth } from "@/shared/notification-delivery";
import { emailVerificationState } from "@/shared/notification-verification";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { Stack, Row } from "@/components/layout";
import { Text } from "@/components/text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import {
  notificationChannelLabel,
  type NotificationRecord,
} from "@/features/notifications/notification-types";
import { NotificationVerificationDialog } from "@/features/notifications/notification-verification-dialog";

type NotificationDisplayState =
  | { kind: "none" }
  | { kind: "unverified-email"; address: string; error: string | null }
  | { kind: "delivery-failed"; error: string; attemptedAt: number | null }
  | { kind: "delivered"; deliveredAt: number };

function notificationDisplayState(notification: NotificationRecord): NotificationDisplayState {
  if (notification.connection.channel === "email") {
    const verification = emailVerificationState(notification, Date.now());

    if (verification.kind !== "verified") {
      return {
        kind: "unverified-email",
        address: notification.connection.address,
        error: verification.kind === "send-failed" ? verification.error : null,
      };
    }
  }

  const health = notificationDeliveryHealth(notification);

  switch (health.kind) {
    case "never-attempted":
      return { kind: "none" };
    case "delivered":
      return { kind: "delivered", deliveredAt: health.deliveredAt };
    case "failing":
      return { kind: "delivery-failed", error: health.error, attemptedAt: health.attemptedAt };
  }
}

function eventSummary(notification: NotificationRecord): string {
  const count = notification.enabledEvents.length;

  if (count === 1) return notificationEventLabel(notification.enabledEvents[0]);

  return `${count} events`;
}

function eventTitle(notification: NotificationRecord): string {
  return notification.enabledEvents.map((kind) => notificationEventLabel(kind)).join(", ");
}

function deliveryFailureText(
  state: { error: string; attemptedAt: number | null },
  timeZone: string,
): string {
  if (state.attemptedAt === null) return `Last delivery failed: ${state.error}`;

  return `Last delivery attempt ${formatDateTime(state.attemptedAt, timeZone)} failed: ${state.error}`;
}

function NotificationStatus({
  state,
  timeZone,
}: {
  state: NotificationDisplayState;
  timeZone: string;
}) {
  switch (state.kind) {
    case "none":
      return null;

    case "unverified-email": {
      if (state.error === null) {
        return (
          <Text variant="caption">Verify {state.address} before notifications are delivered.</Text>
        );
      }

      return (
        <Text variant="caption" className="text-destructive-foreground">
          Could not send the verification email: {state.error}
        </Text>
      );
    }

    case "delivery-failed":
      return (
        <Text variant="caption" className="text-destructive-foreground">
          {deliveryFailureText(state, timeZone)}
        </Text>
      );

    case "delivered":
      return (
        <Text variant="caption">Last delivered {formatDateTime(state.deliveredAt, timeZone)}.</Text>
      );
  }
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

  const display = notificationDisplayState(notification);
  const emailUnverified = display.kind === "unverified-email";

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
    <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Row gap={2} className="items-center">
          <span className="truncate text-sm font-medium">
            {notification.label ?? notificationChannelLabel(notification.connection.channel)}
          </span>
          {notification.label ? (
            <Badge variant="secondary">
              {notificationChannelLabel(notification.connection.channel)}
            </Badge>
          ) : null}
        </Row>
        <Text variant="caption" title={eventTitle(notification)}>
          {eventSummary(notification)}
        </Text>
        {display.kind === "none" ? null : (
          <Stack gap={0} className="pt-1">
            <NotificationStatus state={display} timeZone={timeZone} />
          </Stack>
        )}
      </div>
      <Row gap={2} className="shrink-0 flex-wrap sm:justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleSendTest()}
          disabled={sendingTest || emailUnverified}
        >
          <PendingLabel pending={sendingTest} label="Send test" pendingLabel="Sending…" />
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
          <Button type="button" variant="destructive-outline" size="sm">
            Delete
          </Button>
        </ActionConfirmationDialog>
      </Row>
      {emailUnverified ? (
        <NotificationVerificationDialog
          open={verifyOpen}
          onOpenChange={setVerifyOpen}
          notification={notification}
        />
      ) : null}
    </div>
  );
}

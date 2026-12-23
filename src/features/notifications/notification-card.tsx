import { useEffect, useState } from "react";
import { useAction, useMutation } from "convex/react";
import { Link } from "@tanstack/react-router";
import { toast, toastError } from "@/lib/toast";
import { useSendAttemptId } from "@/lib/use-send-attempt-id";
import { api } from "@/convex/_generated/api";
import { notificationEventLabel } from "@/shared/notification-events";
import { deriveNotificationDeliveryState } from "@/shared/notification-delivery";
import type { NotificationDeliveryState } from "@/shared/notification-delivery";
import {
  notificationFailureDetail,
  notificationFailureMessage,
} from "@/shared/notification-failure";
import type {
  NotificationFailure,
  NotificationFailureContext,
} from "@/shared/notification-failure";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { Stack, Row } from "@/components/layout";
import { Text } from "@/components/text";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { notificationChannelLabel } from "@/features/notifications/notification-types";
import type { NotificationRecord } from "@/features/notifications/notification-types";
import { NotificationVerificationDialog } from "@/features/notifications/notification-verification-dialog";
import { casesHandled } from "@/shared/defects";

type NotificationChannel = NotificationRecord["connection"]["channel"];

type UnverifiedEmail =
  | { kind: "awaiting-code"; address: string }
  | { kind: "expired"; address: string }
  | { kind: "locked-out"; address: string }
  | { kind: "send-failed"; failure: NotificationFailure | null };

function codeExpiresAt(notification: NotificationRecord): number | null {
  return notification.verification.kind === "code-sent"
    ? notification.verification.expiresAt
    : null;
}

/** Returns whether the epoch-millisecond `deadline` has passed, flipping to true when it passes while mounted; a hook can't be skipped, so `null` means no deadline. */
function useDeadlinePassed(deadline: number | null): boolean {
  const [passedDeadline, setPassedDeadline] = useState(() =>
    deadline !== null && Date.now() > deadline ? deadline : null,
  );

  useEffect(() => {
    if (deadline === null) return;

    const timer = setTimeout(
      () => setPassedDeadline(deadline),
      Math.max(0, deadline - Date.now() + 1),
    );

    return () => clearTimeout(timer);
  }, [deadline]);

  return deadline !== null && passedDeadline === deadline;
}

function unverifiedEmail(
  notification: NotificationRecord,
  codeExpired: boolean,
): UnverifiedEmail | null {
  if (notification.connection.channel !== "email") return null;

  const verification = notification.verification;

  switch (verification.kind) {
    case "verified":
      return null;
    case "send-failed":
      return { kind: "send-failed", failure: verification.failure ?? null };
    case "locked-out":
      return { kind: "locked-out", address: notification.connection.address };
    case "code-sent":
      if (codeExpired) return { kind: "expired", address: notification.connection.address };

      return { kind: "awaiting-code", address: notification.connection.address };
    case "none":
      return { kind: "awaiting-code", address: notification.connection.address };
    default:
      return casesHandled(verification);
  }
}

function eventSummary(notification: NotificationRecord): string {
  const count = notification.enabledEvents.length;
  const [first] = notification.enabledEvents;

  if (first && count === 1) return notificationEventLabel(first);

  return `${count} events`;
}

function eventTitle(notification: NotificationRecord): string {
  return notification.enabledEvents.map((kind) => notificationEventLabel(kind)).join(", ");
}

function deliveryFailureTitle(attemptedAt: number | null, timeZone: string): string {
  if (attemptedAt === null) return "Last delivery failed.";

  return `Last delivery attempt ${formatDateTime(attemptedAt, timeZone)} failed.`;
}

const LEGACY_FAILURE_STEPS = {
  delivery: "Send a test message to check the connection.",
  verification: "Resend the code.",
} satisfies Record<NotificationFailureContext, string>;

/** Alert for a failed Notification delivery or verification email: the reason with its next step, and the provider's redacted text on a second line, or `title` and a generic next step for a legacy failure without a recorded reason. */
export function NotificationFailureAlert({
  title,
  failure,
  channel,
  context,
}: {
  title: string;
  failure: NotificationFailure | null;
  channel: NotificationChannel;
  context: NotificationFailureContext;
}) {
  const detail = failure === null ? null : notificationFailureDetail(failure, channel);

  return (
    <Alert variant="error">
      <Stack gap={1}>
        <span>
          {title}{" "}
          {failure === null
            ? LEGACY_FAILURE_STEPS[context]
            : notificationFailureMessage(failure, channel, context)}
        </span>
        {detail === null ? null : <Text variant="caption">{detail}</Text>}
      </Stack>
    </Alert>
  );
}

function VerificationStatus({ unverified }: { unverified: UnverifiedEmail }) {
  switch (unverified.kind) {
    case "awaiting-code":
      return (
        <Text variant="caption">
          Verify {unverified.address} before notifications are delivered.
        </Text>
      );
    case "expired":
      return (
        <Text variant="caption">
          The verification code sent to {unverified.address} has expired. Send a new one.
        </Text>
      );
    case "locked-out":
      return (
        <Text variant="caption">
          Too many incorrect codes were entered for {unverified.address}. Send a new code.
        </Text>
      );
    case "send-failed":
      return (
        <NotificationFailureAlert
          title="Could not send the verification email."
          failure={unverified.failure}
          channel="email"
          context="verification"
        />
      );
    default:
      return casesHandled(unverified);
  }
}

/** Shows why an email Notification is unverified (awaiting, expired or locked-out code, or failed send) with its next step; renders nothing once verified or for other channels. */
export function NotificationVerificationStatus({
  notification,
}: {
  notification: NotificationRecord;
}) {
  const codeExpired = useDeadlinePassed(codeExpiresAt(notification));
  const unverified = unverifiedEmail(notification, codeExpired);

  return unverified === null ? null : <VerificationStatus unverified={unverified} />;
}

function DeliveryStatus({
  delivery,
  channel,
  timeZone,
}: {
  delivery: NotificationDeliveryState;
  channel: NotificationChannel;
  timeZone: string;
}) {
  switch (delivery.kind) {
    case "never-attempted":
      return null;

    case "failing":
      return (
        <NotificationFailureAlert
          title={deliveryFailureTitle(delivery.attemptedAt, timeZone)}
          failure={"legacyError" in delivery.failure ? null : delivery.failure}
          channel={channel}
          context="delivery"
        />
      );

    case "delivered":
      return (
        <Text variant="caption">
          Last delivered {formatDateTime(delivery.deliveredAt, timeZone)}.
        </Text>
      );
    default:
      return casesHandled(delivery);
  }
}

/**
 * Card showing one Notification's destination, enabled event summary, verification and delivery
 * state, with actions to send a test, verify an email address, edit or delete it.
 */
export function NotificationCard({
  notification,
  timeZone,
}: {
  notification: NotificationRecord;
  timeZone: string;
}) {
  const sendTest = useAction(api.notifications.manage.sendTest);
  const testSendId = useSendAttemptId();
  const remove = useMutation(api.notifications.manage.remove);
  const [sendingTest, setSendingTest] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);

  const emailUnverified =
    notification.connection.channel === "email" && notification.verification.kind !== "verified";

  const delivery = deriveNotificationDeliveryState(notification);

  async function handleSendTest() {
    setSendingTest(true);

    try {
      await sendTest({
        notificationId: notification._id,
        testId: testSendId.begin(notification._id),
      });
      testSendId.succeeded();
      toast.success("Test message sent");
    } catch (cause) {
      testSendId.failed(cause);
      toastError(cause, "Could not send the test message. Try again.");
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-y-1.5 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-6">
      <div className="flex min-w-0 flex-col gap-0.5">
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
      </div>
      {!emailUnverified && delivery.kind === "never-attempted" ? null : (
        <Stack gap={2} className="sm:col-span-2">
          {emailUnverified ? <NotificationVerificationStatus notification={notification} /> : null}
          <DeliveryStatus
            delivery={delivery}
            channel={notification.connection.channel}
            timeZone={timeZone}
          />
        </Stack>
      )}
      <Row gap={2} className="flex-wrap max-sm:pt-1.5 sm:col-start-2 sm:row-start-1 sm:justify-end">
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
        <Button
          variant="outline"
          size="sm"
          render={
            <Link
              to="/dashboard/settings/notifications/$notificationId"
              params={{ notificationId: notification._id }}
            />
          }
        >
          Edit
        </Button>
        <ActionConfirmationDialog
          title="Delete notification?"
          description="This stops all messages to this destination. This cannot be undone."
          confirmLabel="Delete notification"
          pendingLabel="Deleting…"
          errorLabel="Could not delete the notification. Try again."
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

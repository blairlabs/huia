import { PendingLabel } from "@/components/pending-label";
import { useState } from "react";
import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/form-dialog";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import type { NotificationRecord } from "@/features/notifications/notification-types";
import {
  NOTIFICATION_VERIFICATION_CODE_LENGTH,
  notificationVerificationCodeSchema,
} from "@/shared/notification-settings";

const verificationSchema = z.object({ code: notificationVerificationCodeSchema });

function VerificationFields() {
  const form = useAppFormContext({ defaultValues: { code: "" } });

  return (
    <form.AppField name="code">
      {(field) => (
        <field.TextField
          id="notification-verification-code"
          label="Verification code"
          placeholder="000000"
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={NOTIFICATION_VERIFICATION_CODE_LENGTH}
        />
      )}
    </form.AppField>
  );
}

export function NotificationVerificationDialog({
  open,
  onOpenChange,
  notification,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notification: NotificationRecord;
}) {
  const verify = useMutation(api.notifications.manage.verifyEmail);
  const resend = useMutation(api.notifications.manage.resendEmailVerification);
  const [resending, setResending] = useState(false);

  if (notification.connection.channel !== "email") return null;

  const address = notification.connection.address;

  async function handleResend() {
    setResending(true);

    try {
      const result = await resend({ notificationId: notification._id });

      if (!result.ok) {
        toast.error(result.error);

        return;
      }

      toast.success("Verification email sent");
    } catch (err) {
      toastError(err, "Could not send the verification email");
    } finally {
      setResending(false);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Verify email"
      submitLabel="Verify email"
      pendingLabel="Verifying…"
      errorLabel="Could not verify the email address"
      defaultValues={{ code: "" }}
      getDefaultValues={() => ({ code: "" })}
      validators={{ onSubmit: verificationSchema }}
      onSubmit={async ({ value }) => {
        const parsed = verificationSchema.parse(value);
        const result = await verify({ notificationId: notification._id, code: parsed.code });

        if (!result.ok) throw new Error(result.error);

        toast.success("Email verified");
      }}
    >
      <Stack gap={3}>
        <Text variant="muted">
          Enter the 6-digit code we sent to {address}. Notifications start once the address is
          verified.
        </Text>
        <VerificationFields />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => void handleResend()}
          disabled={resending}
        >
          <PendingLabel pending={resending} label="Resend code" pendingLabel="Sending…" />
        </Button>
      </Stack>
    </FormDialog>
  );
}

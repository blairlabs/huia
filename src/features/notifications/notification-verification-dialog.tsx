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
import { VERIFICATION_CODE_LENGTH, verificationCodeSchema } from "@/shared/verification-code";
import { parseValidated } from "@/lib/schema-validator";

const verificationSchema = z.object({ code: verificationCodeSchema });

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
          maxLength={VERIFICATION_CODE_LENGTH}
        />
      )}
    </form.AppField>
  );
}

/**
 * Dialog for entering or resending the verification code sent to an email Notification's address;
 * renders nothing for non-email channels.
 */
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
      await resend({ notificationId: notification._id });
      toast.success("Verification email sent");
    } catch (cause) {
      toastError(cause, "Could not send the verification email. Try again.");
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
      errorLabel="Could not verify the email address. Try again."
      defaultValues={{ code: "" }}
      getDefaultValues={() => ({ code: "" })}
      validators={{ onSubmit: verificationSchema }}
      onSubmit={async ({ value }) => {
        const parsed = parseValidated(verificationSchema, value);
        const result = await verify({ notificationId: notification._id, code: parsed.code });

        if (!result.ok) return result;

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
          {resending ? "Sending…" : "Resend code"}
        </Button>
      </Stack>
    </FormDialog>
  );
}

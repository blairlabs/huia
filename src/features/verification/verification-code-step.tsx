import { useRef, useState } from "react";
import { Result } from "effect";
import { Row, Stack } from "@/components/layout";
import { BaseSubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { OTPField, OTPFieldInput } from "@/components/ui/otp-field";
import { getUserErrorMessage } from "@/lib/errors";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { toast, toastError } from "@/lib/toast";
import type { VerificationCodeRequestFailure } from "@/features/verification/use-verification-code-request";
import { showVerificationCodeRequestFailure } from "@/features/verification/verification-code-request-feedback";
import { VERIFICATION_CODE_LENGTH } from "@/shared/verification-code";

const CODE_SLOTS = Array.from({ length: VERIFICATION_CODE_LENGTH }, (_, index) => index);

/** Verification code entry step that submits a complete code to onVerify, shows any returned rejection and lets the participant resend or change email. */
export function VerificationCodeStep({
  email,
  onVerify,
  onResend,
  onChangeEmail,
}: {
  email: string;
  onVerify: (code: string) => Promise<string | null>;
  onResend: () => Promise<Result.Result<void, VerificationCodeRequestFailure>>;
  onChangeEmail: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const firstInputRef = useRef<HTMLInputElement>(null);

  async function verify(value: string) {
    if (verifying || resending || value.length !== VERIFICATION_CODE_LENGTH) return;

    setVerifying(true);
    setError(null);

    try {
      const rejection = await onVerify(value);

      if (rejection !== null) {
        setError(rejection);
        setCode("");
        firstInputRef.current?.focus();
      }
    } catch (cause) {
      reportUnexpectedError(cause);
      setError(
        getUserErrorMessage(
          cause,
          "Could not check the code, and your sign-up may have gone through. If you registered, check your email for a ticket; if you joined the waitlist, contact the organisation to confirm.",
        ),
      );
    } finally {
      setVerifying(false);
    }
  }

  async function resend() {
    if (verifying) return;

    setResending(true);

    try {
      const sent = await onResend();

      if (Result.isFailure(sent)) {
        showVerificationCodeRequestFailure(
          sent.failure,
          "Could not send a new code. Wait a minute, then try again.",
        );

        return;
      }

      setCode("");
      setError(null);
      toast.success(`We've sent a new code to ${email}`);
    } catch (cause) {
      toastError(cause, "Could not send a new code. Wait a minute, then try again.");
    } finally {
      setResending(false);
    }
  }

  return (
    <form
      className="step-enter"
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
    >
      <Stack gap={4}>
        <Field invalid={error !== null} className="w-full">
          <FieldLabel>We've sent a code to {email}</FieldLabel>
          <OTPField
            length={VERIFICATION_CODE_LENGTH}
            size="lg"
            value={code}
            onValueChange={setCode}
            onValueComplete={(value) => void verify(value)}
            readOnly={verifying}
            autoComplete="one-time-code"
          >
            {CODE_SLOTS.map((slot) => (
              <OTPFieldInput
                key={slot}
                ref={slot === 0 ? firstInputRef : undefined}
                autoFocus={slot === 0}
                aria-invalid={error ? true : undefined}
              />
            ))}
          </OTPField>
          {error === null ? (
            <FieldDescription>
              Enter the {VERIFICATION_CODE_LENGTH}-digit verification code.
            </FieldDescription>
          ) : (
            <FieldError match role="alert">
              {error}
            </FieldError>
          )}
        </Field>
        <Stack gap={2}>
          <BaseSubmitButton
            size="lg"
            className="w-full"
            pending={verifying}
            pendingLabel="Checking…"
            disabled={code.length !== VERIFICATION_CODE_LENGTH}
          >
            Verify email
          </BaseSubmitButton>
          <Row gap={2} className="justify-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={resending || verifying}
              onClick={() => void resend()}
            >
              {resending ? "Sending…" : "Send a new code"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={verifying}
              onClick={onChangeEmail}
            >
              Use another email
            </Button>
          </Row>
        </Stack>
      </Stack>
    </form>
  );
}

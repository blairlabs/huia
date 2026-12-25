import type { Doc } from "@/convex/_generated/dataModel";
import { applied, ignored, rejected } from "@/shared/state-machine";
import type { TransitionResult } from "@/shared/state-machine";
import { casesHandled } from "@/shared/defects";
import { constantTimeStringEqual } from "@/shared/constant-time-string-equal";
import type { NotificationFailure } from "@/shared/notification-failure";

/** Code lifetime in milliseconds from issuance, not from delivery of the verification email. */
export const EMAIL_VERIFICATION_TTL_MS = 30 * 60 * 1_000;

/** Number of wrong guesses on an unexpired code that triggers lockout. */
export const EMAIL_VERIFICATION_MAX_ATTEMPTS = 5;

/** Persisted verification record that can retain the secret code but does not store expiry as a separate state. */
export type StoredVerification = Doc<"notifications">["verification"];

type StoredVerificationOf<TKind extends StoredVerification["kind"]> = Extract<
  StoredVerification,
  { kind: TKind }
>;

/** Client-facing verification status that retains delivery metadata but omits the secret code. */
export type EmailVerificationView =
  | StoredVerificationOf<"none">
  | Omit<StoredVerificationOf<"code-sent">, "code">
  | Omit<StoredVerificationOf<"send-failed">, "code" | "error">
  | StoredVerificationOf<"locked-out">
  | StoredVerificationOf<"verified">;

/** Minimum stored shape readers need to inspect verification without the rest of the Notification. */
export type EmailVerificationSource = {
  verification: StoredVerification;
};

/** Internal code with epoch-millisecond timestamps and a null send time until the send is recorded. */
export type EmailVerificationCode = {
  code: string;
  expiresAt: number;
  sentAt: number | null;
  attempts: number;
};

/** Working verification state that represents expiry separately from the stored `code-sent` status. */
export type EmailVerificationState =
  | { kind: "awaiting-code" }
  | { kind: "code-sent"; code: EmailVerificationCode }
  | { kind: "expired"; code: EmailVerificationCode }
  | { kind: "send-failed"; code: EmailVerificationCode; failure: NotificationFailure | null }
  | { kind: "locked-out" }
  | { kind: "verified"; verifiedAt: number };

/** Inputs to the verification state machine, with newly issued codes and epoch-millisecond times supplied by the caller. */
export type EmailVerificationEvent =
  | { type: "address-changed"; code: string; now: number }
  | { type: "code-resent"; code: string; now: number }
  | { type: "email-sent"; at: number }
  | { type: "send-failed"; failure: NotificationFailure }
  | { type: "code-entered"; code: string; now: number };

/** Reasons for refusing a submitted code; `locked-out` marks the guess that exhausts the attempt limit. */
export type EmailVerificationRejection = "no-code" | "expired" | "wrong-code" | "locked-out";

/** Verification outcome whose state may record a wrong attempt or lockout even when the code was rejected. */
export type EmailVerificationTransition = TransitionResult<
  EmailVerificationState,
  never,
  never,
  EmailVerificationRejection
>;

/** User-facing feedback keyed by the reason a submitted code was refused. */
export const EMAIL_VERIFICATION_REJECTION_MESSAGES: Record<EmailVerificationRejection, string> = {
  "no-code": "Request a new verification code",
  expired: "That verification code has expired. Send a new one.",
  "wrong-code": "That verification code is not correct",
  "locked-out": "Too many incorrect attempts. Send a new code.",
};

/** Check the stored verified marker without deriving a time-dependent code state. */
export function isEmailVerified(source: EmailVerificationSource): boolean {
  return source.verification.kind === "verified";
}

/** Derive state at the supplied epoch-millisecond time, treating `code-sent` as expired only after its deadline. */
export function deriveEmailVerificationState(
  source: EmailVerificationSource,
  now: number,
): EmailVerificationState {
  const verification = source.verification;

  switch (verification.kind) {
    case "none":
      return { kind: "awaiting-code" };
    case "verified":
      return { kind: "verified", verifiedAt: verification.verifiedAt };
    case "locked-out":
      return { kind: "locked-out" };
    case "send-failed":
      return {
        kind: "send-failed",
        code: verificationCode(verification),
        failure: verification.failure ?? null,
      };
    case "code-sent": {
      const code = verificationCode(verification);

      return now > code.expiresAt ? { kind: "expired", code } : { kind: "code-sent", code };
    }

    default:
      return casesHandled(verification);
  }
}

/** Return the retained code for matching send results, even if it has expired or the send failed. */
export function outstandingVerificationCode(state: EmailVerificationState): string | null {
  switch (state.kind) {
    case "code-sent":
    case "expired":
    case "send-failed":
      return state.code.code;
    case "awaiting-code":
    case "locked-out":
    case "verified":
      return null;
    default:
      return casesHandled(state);
  }
}

/** Apply a verification event; callers must match delivery results to the outstanding code before applying them. */
export function transitionEmailVerification(
  state: EmailVerificationState,
  event: EmailVerificationEvent,
): EmailVerificationTransition {
  if (event.type === "address-changed") {
    return applied(issuedCode(event.code, event.now));
  }

  switch (state.kind) {
    case "awaiting-code":
    case "locked-out":
      return transitionWithoutCode(state, event);
    case "code-sent":
    case "expired":
    case "send-failed":
      return transitionWithCode(state, event);
    case "verified":
      return ignored(state);
    default:
      return casesHandled(state);
  }
}

/** Convert working state for storage, recording an expired code as `code-sent` so expiry can be derived on read. */
export function emailVerificationValue(state: EmailVerificationState): StoredVerification {
  switch (state.kind) {
    case "awaiting-code":
      return { kind: "none" };
    case "locked-out":
      return { kind: "locked-out" };
    case "code-sent":
      return codeSentValue(state.code);
    case "expired":
      return codeSentValue(state.code);
    case "send-failed":
      return {
        ...codeSentValue(state.code),
        kind: "send-failed",
        failure: state.failure ?? undefined,
      };
    case "verified":
      return { kind: "verified", verifiedAt: state.verifiedAt };
    default:
      return casesHandled(state);
  }
}

/** Remove the secret code before returning stored verification details to the client. */
export function redactedEmailVerification(verification: StoredVerification): EmailVerificationView {
  switch (verification.kind) {
    case "code-sent":
      return {
        kind: "code-sent",
        expiresAt: verification.expiresAt,
        sentAt: verification.sentAt,
        attempts: verification.attempts,
      };
    case "send-failed":
      return {
        kind: "send-failed",
        expiresAt: verification.expiresAt,
        sentAt: verification.sentAt,
        attempts: verification.attempts,
        failure: verification.failure,
      };
    case "none":
    case "locked-out":
    case "verified":
      return verification;
    default:
      return casesHandled(verification);
  }
}

function verificationCode(
  stored: StoredVerificationOf<"code-sent" | "send-failed">,
): EmailVerificationCode {
  return {
    code: stored.code,
    expiresAt: stored.expiresAt,
    sentAt: stored.sentAt ?? null,
    attempts: stored.attempts,
  };
}

function codeSentValue(code: EmailVerificationCode): StoredVerificationOf<"code-sent"> {
  return {
    kind: "code-sent",
    code: code.code,
    expiresAt: code.expiresAt,
    sentAt: code.sentAt ?? undefined,
    attempts: code.attempts,
  };
}

function issuedCode(code: string, now: number): EmailVerificationState {
  return {
    kind: "code-sent",
    code: { code, expiresAt: now + EMAIL_VERIFICATION_TTL_MS, sentAt: null, attempts: 0 },
  };
}

function transitionWithoutCode(
  state: { kind: "awaiting-code" } | { kind: "locked-out" },
  event: Exclude<EmailVerificationEvent, { type: "address-changed" }>,
): EmailVerificationTransition {
  switch (event.type) {
    case "code-resent":
      return applied(issuedCode(event.code, event.now));
    case "email-sent":
    case "send-failed":
      return ignored(state);
    case "code-entered":
      return rejected(state, "no-code");
    default:
      return casesHandled(event);
  }
}

function transitionWithCode(
  state:
    | { kind: "code-sent"; code: EmailVerificationCode }
    | { kind: "expired"; code: EmailVerificationCode }
    | { kind: "send-failed"; code: EmailVerificationCode; failure: NotificationFailure | null },
  event: Exclude<EmailVerificationEvent, { type: "address-changed" }>,
): EmailVerificationTransition {
  switch (event.type) {
    case "code-resent":
      return applied(issuedCode(event.code, event.now));
    case "email-sent": {
      const code = { ...state.code, sentAt: event.at };

      return applied({
        kind: event.at > code.expiresAt ? "expired" : "code-sent",
        code,
      });
    }

    case "send-failed":
      return applied({ kind: "send-failed", code: state.code, failure: event.failure });
    case "code-entered":
      return enterCode(state, event.code, event.now);
    default:
      return casesHandled(event);
  }
}

function enterCode(
  state:
    | { kind: "code-sent"; code: EmailVerificationCode }
    | { kind: "expired"; code: EmailVerificationCode }
    | { kind: "send-failed"; code: EmailVerificationCode; failure: NotificationFailure | null },
  entered: string,
  now: number,
): EmailVerificationTransition {
  if (now > state.code.expiresAt) {
    return rejected(state, "expired");
  }

  if (constantTimeStringEqual(entered, state.code.code)) {
    return applied({ kind: "verified", verifiedAt: now });
  }

  const code = { ...state.code, attempts: state.code.attempts + 1 };

  if (code.attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
    return rejected({ kind: "locked-out" }, "locked-out");
  }

  if (state.kind === "send-failed") {
    return rejected({ kind: "send-failed", code, failure: state.failure }, "wrong-code");
  }

  return rejected({ kind: "code-sent", code }, "wrong-code");
}

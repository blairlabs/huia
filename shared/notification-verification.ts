import type { Doc } from "@/convex/_generated/dataModel";

export const EMAIL_VERIFICATION_TTL_MS = 30 * 60 * 1_000;

export const EMAIL_VERIFICATION_MAX_ATTEMPTS = 5;

export type EmailVerificationSource = Pick<
  Doc<"notifications">,
  | "emailVerifiedAt"
  | "emailVerificationCode"
  | "emailVerificationSentAt"
  | "emailVerificationExpiresAt"
  | "emailVerificationAttempts"
  | "emailVerificationError"
>;

export type EmailVerificationCode = {
  code: string;
  expiresAt: number;
  sentAt: number | null;
  attempts: number;
};

export type EmailVerificationState =
  | { kind: "awaiting-code" }
  | { kind: "code-sent"; code: EmailVerificationCode }
  | { kind: "expired"; code: EmailVerificationCode }
  | { kind: "send-failed"; code: EmailVerificationCode; error: string }
  | { kind: "locked-out" }
  | { kind: "verified"; verifiedAt: number };

export type EmailVerificationEvent =
  | { type: "code-issued"; code: string; now: number }
  | { type: "code-resent"; code: string; now: number }
  | { type: "email-sent"; at: number }
  | { type: "send-failed"; error: string }
  | { type: "code-entered"; code: string; now: number };

export type EmailVerificationRejection = "no-code" | "expired" | "wrong-code" | "locked-out";

export type EmailVerificationTransition = {
  state: EmailVerificationState;
  rejection: EmailVerificationRejection | null;
};

export type EmailVerificationFields = {
  emailVerifiedAt: number | undefined;
  emailVerificationCode: string | undefined;
  emailVerificationSentAt: number | undefined;
  emailVerificationExpiresAt: number | undefined;
  emailVerificationAttempts: number | undefined;
  emailVerificationError: string | undefined;
};

export const EMAIL_VERIFICATION_REJECTION_MESSAGES: Record<EmailVerificationRejection, string> = {
  "no-code": "Request a new verification code",
  expired: "That verification code has expired. Send a new one.",
  "wrong-code": "That verification code is not correct",
  "locked-out": "Too many incorrect attempts. Send a new code.",
};

export function isEmailVerified(source: EmailVerificationSource): boolean {
  return source.emailVerifiedAt !== undefined;
}

export function emailVerificationState(
  source: EmailVerificationSource,
  now: number,
): EmailVerificationState {
  if (source.emailVerifiedAt !== undefined) {
    return { kind: "verified", verifiedAt: source.emailVerifiedAt };
  }

  const code = outstandingCode(source);

  if (code === null) {
    return source.emailVerificationAttempts === undefined
      ? { kind: "awaiting-code" }
      : { kind: "locked-out" };
  }

  if (source.emailVerificationError !== undefined) {
    return { kind: "send-failed", code, error: source.emailVerificationError };
  }

  return now > code.expiresAt ? { kind: "expired", code } : { kind: "code-sent", code };
}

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
  }
}

export function transitionEmailVerification(
  state: EmailVerificationState,
  event: EmailVerificationEvent,
): EmailVerificationTransition {
  if (event.type === "code-issued") {
    return { state: issuedCode(event.code, event.now), rejection: null };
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
      return unchanged(state);
  }
}

export function emailVerificationFields(state: EmailVerificationState): EmailVerificationFields {
  switch (state.kind) {
    case "awaiting-code":
      return clearedFields();
    case "locked-out":
      return { ...clearedFields(), emailVerificationAttempts: 0 };
    case "code-sent":
    case "expired":
    case "send-failed":
      return {
        ...clearedFields(),
        emailVerificationCode: state.code.code,
        emailVerificationSentAt: state.code.sentAt ?? undefined,
        emailVerificationExpiresAt: state.code.expiresAt,
        emailVerificationAttempts: state.code.attempts,
        emailVerificationError: state.kind === "send-failed" ? state.error : undefined,
      };
    case "verified":
      return { ...clearedFields(), emailVerifiedAt: state.verifiedAt };
  }
}

function outstandingCode(source: EmailVerificationSource): EmailVerificationCode | null {
  const code = source.emailVerificationCode;
  const expiresAt = source.emailVerificationExpiresAt;

  if (code === undefined || expiresAt === undefined) return null;

  return {
    code,
    expiresAt,
    sentAt: source.emailVerificationSentAt ?? null,
    attempts: source.emailVerificationAttempts ?? 0,
  };
}

function clearedFields(): EmailVerificationFields {
  return {
    emailVerifiedAt: undefined,
    emailVerificationCode: undefined,
    emailVerificationSentAt: undefined,
    emailVerificationExpiresAt: undefined,
    emailVerificationAttempts: undefined,
    emailVerificationError: undefined,
  };
}

function unchanged(state: EmailVerificationState): EmailVerificationTransition {
  return { state, rejection: null };
}

function rejected(
  state: EmailVerificationState,
  rejection: EmailVerificationRejection,
): EmailVerificationTransition {
  return { state, rejection };
}

function issuedCode(code: string, now: number): EmailVerificationState {
  return {
    kind: "code-sent",
    code: { code, expiresAt: now + EMAIL_VERIFICATION_TTL_MS, sentAt: null, attempts: 0 },
  };
}

function transitionWithoutCode(
  state: { kind: "awaiting-code" } | { kind: "locked-out" },
  event: Exclude<EmailVerificationEvent, { type: "code-issued" }>,
): EmailVerificationTransition {
  switch (event.type) {
    case "code-resent":
      return { state: issuedCode(event.code, event.now), rejection: null };
    case "email-sent":
    case "send-failed":
      return unchanged(state);
    case "code-entered":
      return rejected(state, "no-code");
  }
}

function transitionWithCode(
  state:
    | { kind: "code-sent"; code: EmailVerificationCode }
    | { kind: "expired"; code: EmailVerificationCode }
    | { kind: "send-failed"; code: EmailVerificationCode; error: string },
  event: Exclude<EmailVerificationEvent, { type: "code-issued" }>,
): EmailVerificationTransition {
  switch (event.type) {
    case "code-resent":
      return { state: issuedCode(event.code, event.now), rejection: null };
    case "email-sent": {
      const code = { ...state.code, sentAt: event.at };

      return {
        state: { kind: event.at > code.expiresAt ? "expired" : "code-sent", code },
        rejection: null,
      };
    }

    case "send-failed":
      return {
        state: { kind: "send-failed", code: state.code, error: event.error },
        rejection: null,
      };
    case "code-entered":
      return enterCode(state, event.code, event.now);
  }
}

function enterCode(
  state:
    | { kind: "code-sent"; code: EmailVerificationCode }
    | { kind: "expired"; code: EmailVerificationCode }
    | { kind: "send-failed"; code: EmailVerificationCode; error: string },
  entered: string,
  now: number,
): EmailVerificationTransition {
  if (now > state.code.expiresAt) {
    return rejected(state, "expired");
  }

  if (entered === state.code.code) {
    return { state: { kind: "verified", verifiedAt: now }, rejection: null };
  }

  const code = { ...state.code, attempts: state.code.attempts + 1 };

  if (code.attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
    return rejected({ kind: "locked-out" }, "locked-out");
  }

  if (state.kind === "send-failed") {
    return rejected({ kind: "send-failed", code, error: state.error }, "wrong-code");
  }

  return rejected({ kind: "code-sent", code }, "wrong-code");
}

import { useRef } from "react";
import { Data, Result } from "effect";
import type { AltchaHandle } from "@/features/verification/altcha-widget";
import { SpamCheckError } from "@/features/verification/spam-check-error";
import { parseJson } from "@/shared/json";
import {
  VERIFICATION_CODE_REQUEST_PATH,
  verificationCodeRequestRefusedSchema,
  verificationCodeSentSchema,
  type VerificationCodeSent,
} from "@/shared/verification-code";

/** Verified email submission pairing the entered Verification code with the request token issued when it was sent. */
export type Verification = { verificationCode: string; verificationRequest: string };

/** Failure returned when a Verification code request is refused, cannot reach the app, or gets an unreadable answer. */
export class VerificationCodeRequestError extends Data.TaggedError("VerificationCodeRequestError")<{
  readonly operation: "requestVerificationCode";
  readonly reason: "Refused" | "Unreachable" | "Failed" | "UnexpectedResponse";
  readonly eventSlug: string;
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Every expected failure of asking for a Verification code, from the spam check or the request itself. */
export type VerificationCodeRequestFailure = SpamCheckError | VerificationCodeRequestError;

type CodeRequestReply = { readonly ok: boolean; readonly status: number; readonly text: string };

async function postCodeRequest(body: {
  eventSlug: string;
  email: string;
  altcha: string;
}): Promise<Result.Result<CodeRequestReply, VerificationCodeRequestError>> {
  try {
    const response = await fetch(VERIFICATION_CODE_REQUEST_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    const { status } = response;

    if (!response.ok) return Result.succeed({ ok: false, status, text: await response.text() });

    return Result.succeed({ ok: true, status, text: await response.text() });
  } catch (cause) {
    return Result.fail(
      new VerificationCodeRequestError({
        operation: "requestVerificationCode",
        reason: "Unreachable",
        eventSlug: body.eventSlug,
        message:
          "The Verification code request failed before Huia answered, so a code may have been sent. Check the connection and the inbox before requesting another code.",
        cause,
      }),
    );
  }
}

function readCodeRequestReply(
  eventSlug: string,
  reply: CodeRequestReply,
): Result.Result<VerificationCodeSent, VerificationCodeRequestError> {
  const json = Result.getOrUndefined(parseJson(reply.text));

  if (!reply.ok) {
    const refusal = verificationCodeRequestRefusedSchema.safeParse(json);

    return Result.fail(
      new VerificationCodeRequestError({
        operation: "requestVerificationCode",
        reason: refusal.success ? "Refused" : "Failed",
        eventSlug,
        status: reply.status,
        message:
          refusal.data?.message ??
          "The Verification code request failed without a readable refusal. Request another code shortly.",
      }),
    );
  }

  const sent = verificationCodeSentSchema.safeParse(json);

  if (sent.success) return Result.succeed(sent.data);

  return Result.fail(
    new VerificationCodeRequestError({
      operation: "requestVerificationCode",
      reason: "UnexpectedResponse",
      eventSlug,
      status: reply.status,
      message:
        "The Verification code request succeeded without a readable receipt, so the code may have been sent. Check the inbox or request another code.",
      cause: sent.error,
    }),
  );
}

/**
 * Solves the spam check with `altcha`, then requests a Verification code for `email` at the Event,
 * resetting the spam check afterwards.
 *
 * @returns The request receipt, `SpamCheckError` when the spam check is not loaded or fails, or `VerificationCodeRequestError` when the app refuses the request (`Refused`), cannot be reached (`Unreachable`), fails without a refusal (`Failed`), or answers without a readable receipt (`UnexpectedResponse`).
 * @throws Rejects only when `altcha.solve` rejects, which is a defect in the spam check widget.
 */
export async function requestVerificationCode(
  altcha: AltchaHandle | null,
  eventSlug: string,
  email: string,
): Promise<Result.Result<VerificationCodeSent, VerificationCodeRequestFailure>> {
  if (!altcha) {
    return Result.fail(
      new SpamCheckError({
        operation: "solveSpamCheck",
        reason: "NotReady",
        message: "The spam check is still loading. Try again.",
      }),
    );
  }

  try {
    const solved = await altcha.solve();

    if (Result.isFailure(solved)) return Result.fail(solved.failure);

    const reply = await postCodeRequest({ eventSlug, email, altcha: solved.success });

    return Result.flatMap(reply, (received) => readCodeRequestReply(eventSlug, received));
  } finally {
    altcha.reset();
  }
}

/** Hook for a Public page form that exposes the ALTCHA ref and requests a Verification code for the Event, solving the spam check first and resetting it after each request. */
export function useVerificationCodeRequest(eventSlug: string) {
  const altchaRef = useRef<AltchaHandle>(null);

  async function requestCode(
    email: string,
  ): Promise<Result.Result<VerificationCodeSent, VerificationCodeRequestFailure>> {
    return await requestVerificationCode(altchaRef.current, eventSlug, email);
  }

  return { altchaRef, requestCode };
}

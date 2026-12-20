import { useRef } from "react";
import { Data, Result } from "effect";
import type { AltchaHandle } from "@/features/verification/altcha-widget";
import { spamCheckFailure } from "@/features/verification/spam-check-error";
import type { SpamCheckError } from "@/features/verification/spam-check-error";
import { parseJson } from "@/shared/json";
import {
  VERIFICATION_CODE_REQUEST_PATH,
  verificationCodeRequestRefusedSchema,
  verificationCodeSentSchema,
} from "@/shared/verification-code";
import type { VerificationCodeSent } from "@/shared/verification-code";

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

type CodeRequestReply = {
  readonly ok: boolean;
  readonly status: number;
  readonly text: Result.Result<string, unknown>;
};

async function postCodeRequest(body: {
  eventSlug: string;
  email: string;
  altcha: string;
}): Promise<Result.Result<Response, VerificationCodeRequestError>> {
  try {
    return Result.succeed(
      await fetch(VERIFICATION_CODE_REQUEST_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  } catch (cause) {
    return Result.fail(
      new VerificationCodeRequestError({
        operation: "requestVerificationCode",
        reason: "Unreachable",
        eventSlug: body.eventSlug,
        message:
          "The Verification code request failed before Huia answered because the browser could not reach the app. Request another code once the connection is back.",
        cause,
      }),
    );
  }
}

async function readCodeRequestText(response: Response): Promise<CodeRequestReply> {
  const { ok, status } = response;

  try {
    return { ok, status, text: Result.succeed(await response.text()) };
  } catch (cause) {
    return { ok, status, text: Result.fail(cause) };
  }
}

function readCodeRequestReply(
  eventSlug: string,
  reply: CodeRequestReply,
): Result.Result<VerificationCodeSent, VerificationCodeRequestError> {
  const json = Result.getOrUndefined(Result.flatMap(reply.text, parseJson));
  const unreadText = Result.isFailure(reply.text) ? reply.text.failure : undefined;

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
        cause: unreadText,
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
        "The Verification code request succeeded without a readable receipt, so any code sent cannot be used without its verificationRequest token. Request another code after the cooldown.",
      cause: unreadText ?? sent.error,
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
    return spamCheckFailure("NotReady");
  }

  try {
    const solved = await altcha.solve();

    if (Result.isFailure(solved)) return Result.fail(solved.failure);

    const posted = await postCodeRequest({ eventSlug, email, altcha: solved.success });

    if (Result.isFailure(posted)) return Result.fail(posted.failure);

    return readCodeRequestReply(eventSlug, await readCodeRequestText(posted.success));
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

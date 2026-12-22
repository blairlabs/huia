import { useRef } from "react";
import { Data, Effect, Result } from "effect";
import type { AltchaHandle } from "@/features/verification/altcha-widget";
import { spamCheckError } from "@/features/verification/spam-check-error";
import type { SpamCheckError } from "@/features/verification/spam-check-error";
import { runClientEffect } from "@/lib/run-client-effect";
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

function postCodeRequest(body: {
  eventSlug: string;
  email: string;
  altcha: string;
}): Effect.Effect<Response, VerificationCodeRequestError> {
  return Effect.tryPromise({
    try: async (signal) =>
      await fetch(VERIFICATION_CODE_REQUEST_PATH, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal,
      }),
    catch: (cause) =>
      new VerificationCodeRequestError({
        operation: "requestVerificationCode",
        reason: "Unreachable",
        eventSlug: body.eventSlug,
        message:
          "The Verification code request failed because the browser did not receive a response. Request another code once the connection is back.",
        cause,
      }),
  });
}

function readCodeRequestText(response: Response): Effect.Effect<CodeRequestReply> {
  const { ok, status } = response;

  return Effect.promise(async () => await response.text()).pipe(
    Effect.map(Result.succeed),
    Effect.catchDefect((cause) => Effect.succeed(Result.fail(cause))),
    Effect.map((text) => ({ ok, status, text })),
  );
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
 * resetting the spam check afterwards, including when the program dies or is interrupted.
 *
 * @returns A program that succeeds with the request receipt, or fails with `SpamCheckError` when the spam check is not loaded or fails, or `VerificationCodeRequestError` when the app refuses the request (`Refused`), cannot be reached (`Unreachable`), fails without a refusal (`Failed`), or answers without a readable receipt (`UnexpectedResponse`). It dies only when the spam check widget defects.
 */
export function requestVerificationCode(
  altcha: AltchaHandle | null,
  eventSlug: string,
  email: string,
): Effect.Effect<VerificationCodeSent, VerificationCodeRequestFailure> {
  if (!altcha) return Effect.fail(spamCheckError("NotReady"));

  return Effect.gen(function* () {
    const solved = yield* altcha.solve();
    const response = yield* postCodeRequest({ eventSlug, email, altcha: solved });
    const reply = yield* readCodeRequestText(response);

    return yield* Effect.fromResult(readCodeRequestReply(eventSlug, reply));
  }).pipe(Effect.ensuring(Effect.sync(() => altcha.reset())));
}

/** Hook for a Public page form that exposes the ALTCHA ref and requests a Verification code for the Event through `runClientEffect`, solving the spam check first and resetting it after each request. */
export function useVerificationCodeRequest(eventSlug: string) {
  const altchaRef = useRef<AltchaHandle>(null);

  async function requestCode(
    email: string,
  ): Promise<Result.Result<VerificationCodeSent, VerificationCodeRequestFailure>> {
    return await runClientEffect(requestVerificationCode(altchaRef.current, eventSlug, email));
  }

  return { altchaRef, requestCode };
}

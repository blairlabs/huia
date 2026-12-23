import { isValidIP, normalizeIP } from "@better-auth/core/utils/ip";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { Data, Effect } from "effect";
import { internal } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";
import { requireAuthSecret } from "@/convex/auth";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { isEmailConfigured } from "@/convex/lib/resend";
import { CLIENT_IPV6_SUBNET, clientIpHeaderName } from "@/shared/auth";
import { convexErrorMessageSchema } from "@/shared/convex-error";
import { casesHandled } from "@/shared/defects";
import { verificationCodeRequestSchema } from "@/shared/verification-code";

const NO_TRUSTED_REQUESTER = "no-trusted-ip";

function requesterOf(clientIp: string | undefined): string {
  return clientIp && isValidIP(clientIp)
    ? normalizeIP(clientIp, { ipv6Subnet: CLIENT_IPV6_SUBNET })
    : NO_TRUSTED_REQUESTER;
}

function refused(message: string, status = 400): Response {
  return Response.json({ message }, { status });
}

/** `verificationCodes.issue` refused the request with a `ConvexError` whose `message` is safe to show the person. */
class VerificationCodeRefusedError extends Data.TaggedError("VerificationCodeRefusedError")<{
  readonly operation: "issueVerificationCode";
  readonly reason: "ConvexError";
  readonly message: string;
  readonly cause: unknown;
}> {}

type IssueVerificationCodeArgs = FunctionArgs<typeof internal.verificationCodes.issue>;

type IssuedVerificationCode = FunctionReturnType<typeof internal.verificationCodes.issue>;

/** Translates a readable `ConvexError` from `verificationCodes.issue`, and rethrows any other rejection as a defect. */
function verificationCodeRefused(cause: unknown): VerificationCodeRefusedError {
  const message =
    cause instanceof ConvexError ? convexErrorMessageSchema.safeParse(cause.data) : null;

  if (!message?.success) throw cause;

  return new VerificationCodeRefusedError({
    operation: "issueVerificationCode",
    reason: "ConvexError",
    message: message.data,
    cause,
  });
}

/**
 * Runs `verificationCodes.issue`.
 *
 * @returns The issued code's expiry, or `VerificationCodeRefusedError` when it refuses with a readable `ConvexError`.
 * @throws Dies with any other rejection unchanged.
 */
function issueVerificationCode(
  ctx: ActionCtx,
  args: IssueVerificationCodeArgs,
): Effect.Effect<IssuedVerificationCode, VerificationCodeRefusedError> {
  return Effect.tryPromise({
    try: () => ctx.runMutation(internal.verificationCodes.issue, args),
    catch: verificationCodeRefused,
  });
}

const answerVerificationCodeRequest = Effect.fn("answerVerificationCodeRequest")(function* (
  ctx: ActionCtx,
  request: Request,
) {
  const proxySecret = requireAuthSecret("AUTH_PROXY_SECRET", true);
  const forwardedIp = request.headers.get(clientIpHeaderName(proxySecret));

  if (forwardedIp === null) {
    yield* Effect.logWarning(
      "Refused a verification code request that did not come through the web server. If the registration form's own requests are refused, set HUIA_AUTH_PROXY_SECRET on the web server to the same value as AUTH_PROXY_SECRET on Convex.",
    );

    return refused("Request verification codes through the app", 403);
  }

  const json: unknown = yield* Effect.promise(() => request.json().catch(() => null));
  const body = verificationCodeRequestSchema.safeParse(json);

  if (!body.success)
    return refused("Invalid verification code request. Reload the page and request a code again.");

  const requester = requesterOf(forwardedIp.trim());

  if (!isEmailConfigured()) {
    yield* Effect.logError(
      "Refused a verification code request because email delivery is not configured. Set RESEND_API_KEY on Convex.",
    );

    return refused("Email delivery is not configured. Contact the organisation.");
  }

  return yield* issueVerificationCode(ctx, { ...body.data, requester }).pipe(
    Effect.map((issued) => Response.json(issued)),
    Effect.catchTag("VerificationCodeRefusedError", (error) =>
      Effect.succeed(refused(error.message)),
    ),
  );
});

/** Handle a proxied Public page Verification code HTTP request, requiring the trusted client IP header and valid payload, issuing the code, and mapping `ConvexError` messages to HTTP 400 responses. */
export async function handleVerificationCodeRequest(
  ctx: ActionCtx,
  request: Request,
): Promise<Response> {
  return await runConvexAction(answerVerificationCodeRequest(ctx, request), casesHandled);
}

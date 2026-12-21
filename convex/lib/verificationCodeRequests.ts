import { isValidIP, normalizeIP } from "@better-auth/core/utils/ip";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { Data, Result } from "effect";
import { internal } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";
import { requireAuthSecret } from "@/convex/auth";
import { isEmailConfigured } from "@/convex/lib/resend";
import { CLIENT_IPV6_SUBNET, clientIpHeaderName } from "@/shared/auth";
import { convexErrorMessageSchema } from "@/shared/convex-error";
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

/**
 * Runs `verificationCodes.issue`, translating a readable `ConvexError` refusal into `VerificationCodeRefusedError`.
 *
 * @throws {unknown} Rethrows any other rejection unchanged as a defect.
 */
async function issueVerificationCode(
  ctx: ActionCtx,
  args: IssueVerificationCodeArgs,
): Promise<Result.Result<IssuedVerificationCode, VerificationCodeRefusedError>> {
  try {
    return Result.succeed(await ctx.runMutation(internal.verificationCodes.issue, args));
  } catch (cause) {
    const message =
      cause instanceof ConvexError ? convexErrorMessageSchema.safeParse(cause.data) : null;

    if (!message?.success) throw cause;

    return Result.fail(
      new VerificationCodeRefusedError({
        operation: "issueVerificationCode",
        reason: "ConvexError",
        message: message.data,
        cause,
      }),
    );
  }
}

/** Handle a proxied Public page Verification code HTTP request, requiring the trusted client IP header and valid payload, issuing the code, and mapping `ConvexError` messages to HTTP 400 responses. */
export async function handleVerificationCodeRequest(
  ctx: ActionCtx,
  request: Request,
): Promise<Response> {
  const proxySecret = requireAuthSecret("AUTH_PROXY_SECRET", true);
  const forwardedIp = request.headers.get(clientIpHeaderName(proxySecret));

  if (forwardedIp === null) return refused("Request verification codes through the app", 403);

  const body = verificationCodeRequestSchema.safeParse(await request.json().catch(() => null));

  if (!body.success)
    return refused("Invalid verification code request. Reload the page and request a code again.");

  const requester = requesterOf(forwardedIp.trim());

  if (!isEmailConfigured())
    return refused("Email delivery is not configured. Contact the organisation.");

  return Result.match(await issueVerificationCode(ctx, { ...body.data, requester }), {
    onSuccess: (issued) => Response.json(issued),
    onFailure: (error) => refused(error.message),
  });
}

import { isValidIP, normalizeIP } from "@better-auth/core/utils/ip";
import { ConvexError } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { ActionCtx } from "@/convex/_generated/server";
import { requireAuthSecret } from "@/convex/auth";
import { isEmailConfigured } from "@/convex/lib/resend";
import { clientIpHeaderName } from "@/shared/auth";
import { convexErrorMessageSchema } from "@/shared/convex-error";
import type { Requester } from "@/convex/lib/verificationCodes";
import { verificationCodeRequestSchema } from "@/shared/verification-code";

const NO_TRUSTED_REQUESTER = "no-trusted-ip";
const REQUESTER_NETWORK_IPV6_PREFIX = 48;

function requesterOf(clientIp: string | undefined): Requester {
  if (!clientIp || !isValidIP(clientIp)) {
    return { address: NO_TRUSTED_REQUESTER, network: NO_TRUSTED_REQUESTER };
  }

  return {
    address: normalizeIP(clientIp),
    network: normalizeIP(clientIp, { ipv6Subnet: REQUESTER_NETWORK_IPV6_PREFIX }),
  };
}

function refused(message: string, status = 400): Response {
  return Response.json({ message }, { status });
}

export async function handleVerificationCodeRequest(
  ctx: ActionCtx,
  request: Request,
): Promise<Response> {
  const body = verificationCodeRequestSchema.safeParse(await request.json().catch(() => null));

  if (!body.success) return refused("Invalid Verification code request");

  const proxySecret = requireAuthSecret("AUTH_PROXY_SECRET", true);
  const requester = requesterOf(request.headers.get(clientIpHeaderName(proxySecret))?.trim());

  if (!isEmailConfigured()) return refused("Email delivery is not configured");

  try {
    return Response.json(
      await ctx.runMutation(internal.verificationCodes.issue, {
        ...body.data,
        requester,
      }),
    );
  } catch (error) {
    const message =
      error instanceof ConvexError ? convexErrorMessageSchema.safeParse(error.data) : null;

    if (message?.success) return refused(message.data);

    throw error;
  }
}

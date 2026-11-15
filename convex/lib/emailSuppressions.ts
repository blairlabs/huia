import type { EmailEvent } from "@convex-dev/resend";
import { v } from "convex/values";
import type { Doc } from "@/convex/_generated/dataModel";
import { internalQuery, type MutationCtx, type QueryCtx } from "@/convex/_generated/server";
import type { EmailHandle } from "@/convex/lib/resend";
import type { EmailSuppressionReason } from "@/shared/email-suppression";

const ANGLE_ADDRESS = /<([^<>]+)>\s*$/;

export function emailSuppressionAddress(recipient: string): string {
  const address = ANGLE_ADDRESS.exec(recipient)?.[1] ?? recipient;

  return address.trim().toLowerCase();
}

export async function findEmailSuppression(
  ctx: QueryCtx | MutationCtx,
  recipient: string,
): Promise<Doc<"emailSuppressions"> | null> {
  return await ctx.db
    .query("emailSuppressions")
    .withIndex("by_address", (q) => q.eq("address", emailSuppressionAddress(recipient)))
    .first();
}

export const find = internalQuery({
  args: { recipient: v.string() },
  handler: async (ctx, { recipient }) => await findEmailSuppression(ctx, recipient),
});

function suppressionReasonFromEvent(event: EmailEvent): EmailSuppressionReason | null {
  switch (event.type) {
    case "email.bounced":
      return event.data.bounce.type === "Permanent" ? "hard_bounce" : null;
    case "email.complained":
      return "complaint";
    default:
      return null;
  }
}

export async function recordEmailSuppression(
  ctx: MutationCtx,
  handle: EmailHandle,
  event: EmailEvent,
): Promise<void> {
  const reason = suppressionReasonFromEvent(event);

  if (reason === null) return;

  const recipients = Array.isArray(event.data.to) ? event.data.to : [event.data.to];

  for (const recipient of recipients) {
    if (await findEmailSuppression(ctx, recipient)) continue;

    await ctx.db.insert("emailSuppressions", {
      address: emailSuppressionAddress(recipient),
      reason,
      ...handle,
    });
  }
}

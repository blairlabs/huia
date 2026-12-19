import { casesHandled } from "@/shared/defects";
import type { EmailEvent } from "@convex-dev/resend";
import { v } from "convex/values";
import type { Doc } from "@/convex/_generated/dataModel";
import { internalQuery } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { EmailHandle } from "@/convex/lib/resend";
import type { EmailSuppressionReason } from "@/shared/email-suppression";

const ANGLE_ADDRESS = /<([^<>]+)>\s*$/;

/** Extracts the bare address from an optional `"Name <addr>"` recipient string and normalises it to trimmed lowercase. */
export function emailSuppressionAddress(recipient: string): string {
  const address = ANGLE_ADDRESS.exec(recipient)?.[1] ?? recipient;

  return address.trim().toLowerCase();
}

/** Looks up a Suppressed address record matching the normalised email of `recipient`, or `null` if none exists. */
export async function findEmailSuppression(
  ctx: QueryCtx | MutationCtx,
  recipient: string,
): Promise<Doc<"emailSuppressions"> | null> {
  return await ctx.db
    .query("emailSuppressions")
    .withIndex("by_address", (q) => q.eq("address", emailSuppressionAddress(recipient)))
    .first();
}

/** Internal query looking up a Suppressed address record for `recipient`, or `null` if not suppressed. */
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
    case "email.sent":
    case "email.delivered":
    case "email.delivery_delayed":
    case "email.opened":
    case "email.clicked":
    case "email.failed":
      return null;
    default:
      return casesHandled(event);
  }
}

/** Records a Suppressed address entry for each unsuppressed recipient on permanent bounce or spam complaint webhook events. */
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

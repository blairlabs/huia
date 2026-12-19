import { vEmailId } from "@convex-dev/resend";
import type { EmailId } from "@convex-dev/resend";
import { v } from "convex/values";
import { components } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import { getEmailStatus } from "@/convex/lib/resend";

/** Internal mutation that idempotently claims a manual email record by `idempotencyKey` and reports whether sending is still needed. */
export const claim = internalMutation({
  args: {
    idempotencyKey: v.string(),
    from: v.string(),
    to: v.string(),
    replyTo: v.optional(v.array(v.string())),
    subject: v.string(),
  },
  returns: v.object({ resendEmailId: vEmailId, needsSend: v.boolean() }),
  handler: async (ctx, { idempotencyKey, ...email }) => {
    const existing = await ctx.db
      .query("manualEmails")
      .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", idempotencyKey))
      .first();

    if (existing) {
      const status = await getEmailStatus(ctx, existing.resendEmailId);

      return {
        resendEmailId: existing.resendEmailId,
        needsSend: status?.status === "queued" || status?.status === "failed",
      };
    }

    // SAFETY: createManualEmail returns the component's email id, which is what EmailId brands.
    // eslint-disable-next-line typescript/no-unsafe-type-assertion -- the component's generated API types its email id as a plain string.
    const resendEmailId = (await ctx.runMutation(
      components.resend.lib.createManualEmail,
      email,
    )) as EmailId;

    await ctx.db.insert("manualEmails", { idempotencyKey, resendEmailId });

    return { resendEmailId, needsSend: true };
  },
});

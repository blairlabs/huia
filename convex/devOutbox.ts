import type { EmailEvent } from "@convex-dev/resend";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { recordEmailEvent } from "./communicationsDispatch";
import { deleteTableBatch } from "./lib/batch";
import { assertLocalDeployment, isLocalDeployment } from "./lib/localMode";

// The dev outbox: on a local Convex backend without RESEND_API_KEY,
// `sendEmail` (lib/resend.ts) captures email here instead of sending it, and
// /dev/mailbox shows it. Each captured email then gets the `email.sent` and
// `email.delivered` events Resend would send, recorded through the same
// `recordEmailEvent` the Resend webhook drives, so campaign deliveries move
// through the same statuses as in production. Nothing here reads or writes
// data on a cloud deployment.

// Delays before the simulated events, so outcomes arrive after the send like
// real webhooks do.
const SIMULATED_SENT_AFTER_MS = 1_000;
const SIMULATED_DELIVERED_AFTER_MS = 3_000;
const MAILBOX_LIMIT = 200;

type OutboxStatus = Doc<"devOutbox">["status"];
const OUTBOX_STATUS_RANK: Record<OutboxStatus, number> = { queued: 0, sent: 1, delivered: 2 };

export const capture = internalMutation({
  args: {
    from: v.string(),
    to: v.string(),
    replyTo: v.optional(v.string()),
    subject: v.string(),
    html: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    assertLocalDeployment("The dev outbox only exists on a local Convex backend");
    const existing = await ctx.db
      .query("devOutbox")
      .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();
    if (existing) return existing._id;

    const outboxId = await ctx.db.insert("devOutbox", { ...args, status: "queued" });
    await ctx.scheduler.runAfter(SIMULATED_SENT_AFTER_MS, internal.devOutbox.simulateEvent, {
      outboxId,
      type: "email.sent",
    });
    await ctx.scheduler.runAfter(SIMULATED_DELIVERED_AFTER_MS, internal.devOutbox.simulateEvent, {
      outboxId,
      type: "email.delivered",
    });
    return outboxId;
  },
});

export const simulateEvent = internalMutation({
  args: {
    outboxId: v.id("devOutbox"),
    type: v.union(v.literal("email.sent"), v.literal("email.delivered")),
  },
  handler: async (ctx, { outboxId, type }) => {
    const email = await ctx.db.get(outboxId);
    if (!email) return;

    const status: OutboxStatus = type === "email.sent" ? "sent" : "delivered";
    if (OUTBOX_STATUS_RANK[status] > OUTBOX_STATUS_RANK[email.status]) {
      await ctx.db.patch(outboxId, { status });
    }

    const event: EmailEvent = {
      type,
      created_at: new Date().toISOString(),
      data: {
        email_id: outboxId,
        created_at: new Date(email._creationTime).toISOString(),
        from: email.from,
        to: email.to,
        reply_to: email.replyTo,
        subject: email.subject,
      },
    };
    await recordEmailEvent(ctx, { devOutboxId: outboxId }, event);
  },
});

/** The mailbox, newest first, without bodies. Null on a cloud deployment. */
// Dev only: returns null unless isLocalDeployment().
// eslint-disable-next-line @convex-dev/require-access-control
export const list = query({
  args: {},
  handler: async (ctx) => {
    if (!isLocalDeployment()) return null;
    const emails = await ctx.db.query("devOutbox").order("desc").take(MAILBOX_LIMIT);
    return emails.map(({ _id, _creationTime, from, to, subject, status }) => ({
      _id,
      _creationTime,
      from,
      to,
      subject,
      status,
    }));
  },
});

/** One captured email with its body. Null on a cloud deployment. */
// Dev only: returns null unless isLocalDeployment().
// eslint-disable-next-line @convex-dev/require-access-control
export const get = query({
  args: { id: v.id("devOutbox") },
  handler: async (ctx, { id }) => {
    if (!isLocalDeployment()) return null;
    return await ctx.db.get(id);
  },
});

/** Deletes one batch of the mailbox. Returns true once it is empty. */
function clearBatch(ctx: MutationCtx): Promise<boolean> {
  return deleteTableBatch(ctx, "devOutbox");
}

async function clearOutbox(ctx: MutationCtx) {
  if (!(await clearBatch(ctx))) {
    await ctx.scheduler.runAfter(0, internal.devOutbox.clearRemaining, {});
  }
}

export const clear = mutation({
  args: {},
  handler: async (ctx) => {
    assertLocalDeployment("The dev outbox only exists on a local Convex backend");
    await clearOutbox(ctx);
  },
});

export const clearRemaining = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertLocalDeployment("The dev outbox only exists on a local Convex backend");
    await clearOutbox(ctx);
  },
});

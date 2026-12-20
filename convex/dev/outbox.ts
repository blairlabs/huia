import type { EmailEvent } from "@convex-dev/resend";
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import { recordEmailEvent } from "@/convex/communications/campaignDispatch";
import { deleteTableBatch } from "@/convex/lib/batch";
import { emailAttachment } from "@/convex/lib/emailAttachment";
import { localDevMutation, localDevQuery } from "@/convex/lib/functions";
import { assertLocalDeployment } from "@/convex/lib/localMode";
import { casesHandled } from "@/shared/defects";
import { defineStatusMachine } from "@/shared/status-machine";

const SIMULATED_SENT_AFTER_MS = 1_000;
const SIMULATED_DELIVERED_AFTER_MS = 3_000;
const MAILBOX_LIMIT = 200;

const DEV_OUTBOX_ONLY_MESSAGE =
  "The dev outbox only exists on a local Convex backend. Set CONVEX_DEPLOYMENT to a local: deployment, or remove it from both the environment and .env.local, then run `pnpm dev` and call it again against that backend.";

type OutboxStatus = Doc<"devOutbox">["status"];

type OutboxEvent = Exclude<OutboxStatus, "queued">;

const outboxMachine = defineStatusMachine<OutboxStatus, OutboxEvent>({
  queued: { sent: "sent", delivered: "delivered", bounced: "bounced", complained: "complained" },
  sent: { delivered: "delivered", bounced: "bounced", complained: "complained" },
  delivered: { bounced: "bounced", complained: "complained" },
  bounced: {},
  complained: {},
});

const simulatedEventType = v.union(
  v.literal("email.sent"),
  v.literal("email.delivered"),
  v.literal("email.bounced"),
  v.literal("email.complained"),
);

type SimulatedEventType = Infer<typeof simulatedEventType>;

const outboxStatusForEvent: Record<SimulatedEventType, OutboxEvent> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.bounced": "bounced",
  "email.complained": "complained",
};

function simulatedEmailEvent(email: Doc<"devOutbox">, type: SimulatedEventType): EmailEvent {
  const common = {
    created_at: new Date().toISOString(),
    data: {
      email_id: email._id,
      created_at: new Date(email._creationTime).toISOString(),
      from: email.from,
      to: email.to,
      reply_to: email.replyTo,
      subject: email.subject,
    },
  };

  switch (type) {
    case "email.bounced":
      return {
        type,
        created_at: common.created_at,
        data: {
          ...common.data,
          bounce: {
            type: "Permanent",
            subType: "General",
            message: "Simulated permanent bounce",
          },
        },
      };
    case "email.sent":
    case "email.delivered":
    case "email.complained":
      return { type, ...common };
    default:
      return casesHandled(type, "Unknown simulated email event");
  }
}

async function simulateOutboxEvent(
  ctx: MutationCtx,
  outboxId: Id<"devOutbox">,
  type: SimulatedEventType,
): Promise<void> {
  const email = await ctx.db.get("devOutbox", outboxId);

  if (!email) return;

  const next = nextOutboxStatus(email.status, outboxStatusForEvent[type]);

  if (next !== null) {
    await ctx.db.patch("devOutbox", outboxId, { status: next });
  }

  await recordEmailEvent(ctx, { devOutboxId: outboxId }, simulatedEmailEvent(email, type));
}

/** Computes the next dev outbox status for a simulated email event, returning `null` if the transition is disallowed. */
export const nextOutboxStatus = outboxMachine.next;

/** Records an outbound email in the local dev outbox deduplicated by `idempotencyKey` and schedules simulated sent and delivered events. */
export const capture = internalMutation({
  args: {
    from: v.string(),
    to: v.string(),
    replyTo: v.optional(v.string()),
    subject: v.string(),
    html: v.string(),
    attachments: v.optional(v.array(emailAttachment)),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    assertLocalDeployment(DEV_OUTBOX_ONLY_MESSAGE);

    const existing = await ctx.db
      .query("devOutbox")
      .withIndex("by_idempotency_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();

    if (existing) return existing._id;

    const outboxId = await ctx.db.insert("devOutbox", { ...args, status: "queued" });
    await ctx.scheduler.runAfter(SIMULATED_SENT_AFTER_MS, internal.dev.outbox.simulateEvent, {
      outboxId,
      type: "email.sent",
    });
    await ctx.scheduler.runAfter(SIMULATED_DELIVERED_AFTER_MS, internal.dev.outbox.simulateEvent, {
      outboxId,
      type: "email.delivered",
    });

    return outboxId;
  },
});

/** Applies a simulated email lifecycle event to a dev outbox entry and records it like a provider event: Suppressed address, then Campaign delivery or Notification email status. */
export const simulateEvent = internalMutation({
  args: { outboxId: v.id("devOutbox"), type: simulatedEventType },
  handler: async (ctx, { outboxId, type }) => {
    await simulateOutboxEvent(ctx, outboxId, type);
  },
});

/** Simulates a permanent bounce or spam complaint for a dev outbox email on a local deployment. */
export const simulateProblem = localDevMutation({
  message: DEV_OUTBOX_ONLY_MESSAGE,
  args: {
    outboxId: v.id("devOutbox"),
    type: v.union(v.literal("email.bounced"), v.literal("email.complained")),
  },
  handler: async (ctx, { outboxId, type }) => {
    await simulateOutboxEvent(ctx, outboxId, type);
  },
});

/** Lists the most recent dev outbox email summaries (capped at 200) on a local deployment. */
export const list = localDevQuery({
  args: {},
  handler: async (ctx) => {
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

/** Fetches a full dev outbox email record by ID on a local deployment, or `null` when absent. */
export const get = localDevQuery({
  args: { id: v.id("devOutbox") },
  handler: async (ctx, { id }) => await ctx.db.get("devOutbox", id),
});

function clearBatch(ctx: MutationCtx): Promise<boolean> {
  return deleteTableBatch(ctx, "devOutbox");
}

async function clearOutbox(ctx: MutationCtx) {
  if (!(await clearBatch(ctx))) {
    await ctx.scheduler.runAfter(0, internal.dev.outbox.clearRemaining, {});
  }
}

/** Starts batched deletion of all dev outbox emails on a local deployment. */
export const clear = localDevMutation({
  message: DEV_OUTBOX_ONLY_MESSAGE,
  args: {},
  handler: async (ctx) => {
    await clearOutbox(ctx);
  },
});

/** Continues batched deletion of remaining dev outbox emails on a local deployment. */
export const clearRemaining = internalMutation({
  args: {},
  handler: async (ctx) => {
    assertLocalDeployment(DEV_OUTBOX_ONLY_MESSAGE);
    await clearOutbox(ctx);
  },
});

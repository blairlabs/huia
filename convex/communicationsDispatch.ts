import { v } from "convex/values";
import { vOnEmailEventArgs, type EmailEvent, type EmailStatus } from "@convex-dev/resend";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { getEmailStatus, sendEmail, type SentEmail } from "./lib/resend";

// Recipients per batch. Each batch is one dispatch mutation (enumerate and
// insert pending deliveries), one Node action (render and enqueue), and one
// finishCampaignBatch mutation. Batches run one after another, so the campaign
// document has a single writer and takes a couple of writes per batch, not
// one per delivery.
const DISPATCH_BATCH = 100;

// The send action runs for at most 10 minutes. A batch still active well past
// that lost its action, so the stalled-campaign sweep fails what it left
// pending and moves the campaign on.
const STALLED_BATCH_MS = 30 * 60 * 1000;

// The Resend component retries a failed send 5 times with exponential backoff
// from 30s (about 15 minutes in total) and emits no event when it gives up.
// Deliveries still "queued" after this long are reconciled from the
// component's own status.
const QUEUED_RECONCILE_AFTER_MS = 60 * 60 * 1000;
const RECONCILE_BATCH = 100;

const SEND_INCOMPLETE_ERROR = "Send did not complete";

type DeliveryStatus = Doc<"emailDeliveries">["status"];

// Statuses only move forward. Resend webhook events can arrive out of order
// (e.g. delivered before sent), so a lower-ranked event never overwrites a
// higher one.
const DELIVERY_STATUS_RANK: Record<DeliveryStatus, number> = {
  pending: 0,
  queued: 1,
  sent: 2,
  delivered: 3,
  bounced: 4,
  complained: 4,
  failed: 4,
};

type DeliveryUpdate = { status: DeliveryStatus; error?: string };

async function applyDeliveryUpdate(
  ctx: MutationCtx,
  delivery: Doc<"emailDeliveries">,
  update: DeliveryUpdate,
): Promise<boolean> {
  if (DELIVERY_STATUS_RANK[update.status] <= DELIVERY_STATUS_RANK[delivery.status]) return false;
  await ctx.db.patch("emailDeliveries", delivery._id, {
    status: update.status,
    error: update.error,
    updatedAt: Date.now(),
  });

  return true;
}

// Walks one page of the event's registrations, inserting a pending delivery
// for every registration (campaigns are service messages, so there is no
// opt-out; a contact with two registrations gets one email per registration),
// then hands the page to the send action. The first invocation moves the
// campaign to "sending"; cancelScheduled only accepts "scheduled", so a
// cancel racing a dispatch that has started is rejected.
export const dispatch = internalMutation({
  args: {
    campaignId: v.id("emailCampaigns"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { campaignId, cursor }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign || campaign.status === "canceled") return;

    // The first dispatch claims the campaign. A second first dispatch — a
    // send-now whose cancel lost the race to a scheduled run that had already
    // started — sees the claim and stops, so nobody is emailed twice.
    if (cursor === null && campaign.dispatchStartedAt !== undefined) return;

    const now = Date.now();

    const page = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", campaign.eventId))
      .paginate({ numItems: DISPATCH_BATCH, cursor });

    const deliveryIds: Id<"emailDeliveries">[] = [];

    for (const reg of page.page) {
      deliveryIds.push(
        await ctx.db.insert("emailDeliveries", {
          campaignId,
          eventId: campaign.eventId,
          registrationId: reg._id,
          toAddress: reg.attendeeEmail,
          status: "pending",
          updatedAt: now,
        }),
      );
    }

    const nextCursor = page.isDone ? null : page.continueCursor;
    const batchNumber = campaign.batchesStarted + 1;
    const hasBatch = deliveryIds.length > 0;

    const patch: Partial<Doc<"emailCampaigns">> = {
      recipientCount: campaign.recipientCount + deliveryIds.length,
      updatedAt: now,
    };

    if (cursor === null) {
      patch.status = "sending";
      patch.dispatchFunctionId = undefined;
      patch.dispatchStartedAt = now;
    }

    if (hasBatch) {
      patch.batchesStarted = batchNumber;
      patch.activeBatch = { number: batchNumber, deliveryIds, nextCursor };
    }

    await ctx.db.patch("emailCampaigns", campaignId, patch);

    if (!hasBatch) {
      await continueOrFinish(ctx, campaignId, nextCursor);

      return;
    }

    await ctx.scheduler.runAfter(0, internal.communicationsSend.sendBatch, {
      campaignId,
      batchNumber,
      deliveryIds,
    });
  },
});

async function continueOrFinish(
  ctx: MutationCtx,
  campaignId: Id<"emailCampaigns">,
  nextCursor: string | null,
) {
  if (nextCursor !== null) {
    await ctx.scheduler.runAfter(0, internal.communicationsDispatch.dispatch, {
      campaignId,
      cursor: nextCursor,
    });

    return;
  }

  const now = Date.now();
  await ctx.db.patch("emailCampaigns", campaignId, { status: "sent", sentAt: now, updatedAt: now });
}

// How to record the failure of a batch's pending deliveries.
type PendingDeliveryFailure = {
  error: string;
  // When set, a pending delivery whose registration is gone records this
  // instead, and the batch's registrations are read alongside the deliveries.
  missingRegistrationError?: string;
};

// Fails every delivery in `deliveryIds` that is still pending, in the order
// given: the single rule for settling a batch of deliveries, shared by a batch
// the send action left behind and a failure the action reports itself. All the
// reads run concurrently, then the patches run one at a time so each delivery
// row is written once.
async function settlePendingDeliveries(
  ctx: MutationCtx,
  deliveryIds: Id<"emailDeliveries">[],
  failure: PendingDeliveryFailure,
): Promise<void> {
  const deliveries = await Promise.all(
    deliveryIds.map((deliveryId) => ctx.db.get("emailDeliveries", deliveryId)),
  );

  const pending = deliveries.filter(
    (delivery): delivery is Doc<"emailDeliveries"> =>
      delivery !== null && delivery.status === "pending",
  );

  const missingRegistrationError = failure.missingRegistrationError;

  const registrations = missingRegistrationError
    ? await Promise.all(
        pending.map((delivery) => ctx.db.get("registrations", delivery.registrationId)),
      )
    : null;

  const now = Date.now();

  for (const [index, delivery] of pending.entries()) {
    await ctx.db.patch("emailDeliveries", delivery._id, {
      status: "failed",
      error:
        registrations?.[index] === null && missingRegistrationError
          ? missingRegistrationError
          : failure.error,
      updatedAt: now,
    });
  }
}

// Closes the campaign's active batch: any of its deliveries the send action
// left pending is failed (so nothing stays pending once the campaign moves
// on), and the next page is dispatched.
async function closeActiveBatch(ctx: MutationCtx, campaign: Doc<"emailCampaigns">) {
  const batch = campaign.activeBatch;

  if (!batch) return;
  await settlePendingDeliveries(ctx, batch.deliveryIds, {
    error: SEND_INCOMPLETE_ERROR,
    missingRegistrationError: "Participant no longer registered",
  });
  const now = Date.now();
  await ctx.db.patch("emailCampaigns", campaign._id, {
    activeBatch: undefined,
    updatedAt: now,
  });
  await continueOrFinish(ctx, campaign._id, batch.nextCursor);
}

// Called by the send action when its batch is done. Guarded on the batch
// number so a late call for a batch the stalled sweep already closed does
// nothing.
export const finishCampaignBatch = internalMutation({
  args: { campaignId: v.id("emailCampaigns"), batchNumber: v.number() },
  handler: async (ctx, { campaignId, batchNumber }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign || campaign.activeBatch?.number !== batchNumber) return;
    await closeActiveBatch(ctx, campaign);
  },
});

// Everything the send action needs to render a batch, read in one query.
// Deliveries that are no longer pending or whose registration is gone are
// left out; finishCampaignBatch settles them.
export const batchSendData = internalQuery({
  args: {
    campaignId: v.id("emailCampaigns"),
    deliveryIds: v.array(v.id("emailDeliveries")),
  },
  handler: async (ctx, { campaignId, deliveryIds }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);
    const event = campaign ? await ctx.db.get("events", campaign.eventId) : null;
    const org = event ? await ctx.db.get("organizations", event.orgId) : null;

    if (!campaign || !event || !org) return null;

    const deliveries = await Promise.all(
      deliveryIds.map((deliveryId) => ctx.db.get("emailDeliveries", deliveryId)),
    );

    const pending = deliveries.filter(
      (delivery): delivery is Doc<"emailDeliveries"> =>
        delivery !== null && delivery.status === "pending",
    );

    const registrations = await Promise.all(
      pending.map((delivery) => ctx.db.get("registrations", delivery.registrationId)),
    );

    const recipients = [];

    for (const [index, delivery] of pending.entries()) {
      const registration = registrations[index];

      if (!registration) continue;
      recipients.push({
        deliveryId: delivery._id,
        registration: {
          attendeeName: registration.attendeeName,
          attendeeEmail: registration.attendeeEmail,
          fieldValues: registration.fieldValues,
        },
      });
    }

    return {
      channel: campaign.channel,
      subject: campaign.subject,
      body: campaign.body,
      fields: campaign.fields,
      eventName: event.name,
      contactEmail: event.contactEmail ?? null,
      orgName: org.name,
      recipients,
    };
  },
});

// Sends one rendered email through `sendEmail`. The registration
// re-check, the enqueue, and the status change happen in one transaction:
// a participant removed mid-campaign is never queued, and the email goes to the address it was rendered for, which must still be the
// participant's current address (otherwise "stale", and the action renders
// again). The pending guard plus the idempotency key mean a delivery is
// queued at most once.
export const enqueueDelivery = internalMutation({
  args: {
    deliveryId: v.id("emailDeliveries"),
    toAddress: v.string(),
    subject: v.string(),
    html: v.string(),
    replyTo: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const delivery = await ctx.db.get("emailDeliveries", args.deliveryId);

    if (!delivery || delivery.status !== "pending") return { kind: "done" as const };
    const now = Date.now();

    const registration = await ctx.db.get("registrations", delivery.registrationId);

    if (!registration) {
      await ctx.db.patch("emailDeliveries", delivery._id, {
        status: "failed",
        error: "Participant no longer registered",
        updatedAt: now,
      });

      return { kind: "done" as const };
    }

    if (registration.attendeeEmail !== args.toAddress) return { kind: "stale" as const };

    const sent = await sendEmail(ctx, {
      to: args.toAddress,
      replyTo: args.replyTo,
      subject: args.subject,
      html: args.html,
      idempotencyKey: `campaign-delivery:${delivery._id}`,
    });

    await ctx.db.patch("emailDeliveries", delivery._id, {
      status: "queued",
      toAddress: args.toAddress,
      ...sent,
      updatedAt: now,
    });

    return { kind: "done" as const };
  },
});

export const failDeliveries = internalMutation({
  args: { deliveryIds: v.array(v.id("emailDeliveries")), error: v.string() },
  handler: async (ctx, { deliveryIds, error }) => {
    await settlePendingDeliveries(ctx, deliveryIds, { error });
  },
});

function deliveryUpdateFromEvent(event: EmailEvent): DeliveryUpdate | null {
  switch (event.type) {
    case "email.sent":
      return { status: "sent" };
    case "email.delivered":
      return { status: "delivered" };
    case "email.bounced":
      return { status: "bounced", error: event.data.bounce.message };
    case "email.complained":
      return { status: "complained" };
    case "email.failed":
      return { status: "failed", error: event.data.failed.reason };
    default:
      return null;
  }
}

async function findDeliveryForEmail(ctx: MutationCtx, sent: SentEmail) {
  if ("resendEmailId" in sent) {
    return await ctx.db
      .query("emailDeliveries")
      .withIndex("by_resend_email_id", (q) => q.eq("resendEmailId", sent.resendEmailId))
      .unique();
  }

  return await ctx.db
    .query("emailDeliveries")
    .withIndex("by_dev_outbox_id", (q) => q.eq("devOutboxId", sent.devOutboxId))
    .unique();
}

// Records a Resend event on the campaign delivery for the email. Events for
// other email (confirmations, waitlist) have no delivery and are ignored.
// Touches only the delivery row, never the campaign. Driven by Resend webhooks
// through handleEmailEvent and, for dev outbox email, by the simulated events
// in devOutbox.ts.
export async function recordEmailEvent(ctx: MutationCtx, sent: SentEmail, event: EmailEvent) {
  const update = deliveryUpdateFromEvent(event);

  if (!update) return;
  const delivery = await findDeliveryForEmail(ctx, sent);

  if (!delivery) return;
  await applyDeliveryUpdate(ctx, delivery, update);
}

// Resend component `onEmailEvent` callback.
export const handleEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  handler: async (ctx, { id, event }) => {
    await recordEmailEvent(ctx, { resendEmailId: id }, event);
  },
});

function deliveryUpdateFromStatus(status: EmailStatus | null): DeliveryUpdate | null {
  if (!status) return { status: "failed", error: "Email record not found" };

  if (status.complained) return { status: "complained" };

  switch (status.status) {
    case "failed":
      return { status: "failed", error: status.errorMessage ?? "Send failed" };
    case "cancelled":
      return { status: "failed", error: "Send was cancelled" };
    case "bounced":
      return { status: "bounced", error: status.errorMessage ?? undefined };
    case "delivered":
      return { status: "delivered" };
    case "sent":
      return { status: "sent" };
    default:
      return null;
  }
}

// The email's current outcome, read from wherever it was sent.
async function deliveryUpdateFromEmail(
  ctx: MutationCtx,
  delivery: Doc<"emailDeliveries">,
): Promise<DeliveryUpdate | null> {
  if (delivery.resendEmailId) {
    return deliveryUpdateFromStatus(await getEmailStatus(ctx, delivery.resendEmailId));
  }

  if (delivery.devOutboxId) {
    const email = await ctx.db.get("devOutbox", delivery.devOutboxId);

    if (!email) return { status: "failed", error: "Email record not found" };

    return email.status === "queued" ? null : { status: email.status };
  }

  return { status: "failed", error: SEND_INCOMPLETE_ERROR };
}

// Cron: the component gives up on a send without emitting an event, so read
// its status for deliveries still "queued" well after the retry window and
// persist the outcome. Rows still in flight are touched so the next run moves
// on to older ones instead of rescanning them.
export const reconcileQueuedDeliveries = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    const stale = await ctx.db
      .query("emailDeliveries")
      .withIndex("by_status_and_updated_at", (q) =>
        q.eq("status", "queued").lt("updatedAt", now - QUEUED_RECONCILE_AFTER_MS),
      )
      .take(RECONCILE_BATCH);

    for (const delivery of stale) {
      const update = await deliveryUpdateFromEmail(ctx, delivery);
      const applied = update ? await applyDeliveryUpdate(ctx, delivery, update) : false;

      if (!applied) await ctx.db.patch("emailDeliveries", delivery._id, { updatedAt: now });
    }

    if (stale.length === RECONCILE_BATCH) {
      await ctx.scheduler.runAfter(
        0,
        internal.communicationsDispatch.reconcileQueuedDeliveries,
        {},
      );
    }
  },
});

// Cron: a send action that died (timeout, crash) never calls
// finishCampaignBatch, leaving the campaign "sending". Close any batch that
// has been active far longer than an action can run.
export const recoverStalledCampaigns = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - STALLED_BATCH_MS;

    const sending = await ctx.db
      .query("emailCampaigns")
      .withIndex("by_status_and_updated_at", (q) =>
        q.eq("status", "sending").lt("updatedAt", cutoff),
      )
      .take(RECONCILE_BATCH);

    for (const campaign of sending) {
      if (!campaign.activeBatch) continue;
      console.warn("Recovering stalled campaign batch", {
        campaignId: campaign._id,
        batch: campaign.activeBatch.number,
      });
      await closeActiveBatch(ctx, campaign);
    }
  },
});

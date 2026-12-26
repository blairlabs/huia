import { v } from "convex/values";
import type { Infer } from "convex/values";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { vOnEmailEventArgs } from "@convex-dev/resend";
import type { EmailEvent, EmailStatus } from "@convex-dev/resend";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import type { MutationCtx } from "@/convex/_generated/server";
import { getEmailStatus, sendEmail } from "@/convex/lib/resend";
import type { EmailHandle } from "@/convex/lib/resend";
import { logSweep, writeLog } from "@/convex/lib/log";
import { emailBrandFor } from "@/convex/lib/emailBrand";
import { listParticipantFields } from "@/convex/lib/participantFields";
import { emailSuppressionAddress, recordEmailSuppression } from "@/convex/lib/emailSuppressions";
import { countRegistrations } from "@/shared/seats";
import {
  CAMPAIGN_SUPPRESSED_REGISTRATION_COUNT_LIMIT,
  CAMPAIGN_SUPPRESSION_COUNT_LIMIT,
} from "@/shared/limits";
import { emailSuppressionMessage } from "@/shared/email-suppression";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { applyNotificationEmailDeliveryEvent } from "@/convex/notifications/emailDelivery";
import { nextDeliveryStatus } from "@/shared/delivery-status";
import type { DeliveryEvent } from "@/shared/delivery-status";
import { commitTransition } from "@/convex/lib/commitTransition";
import type { CommittedTransition, TransitionRejectedError } from "@/convex/lib/commitTransition";
import { deriveCampaignState, transitionCampaign } from "@/convex/communications/campaignState";
import type {
  CampaignEffect,
  CampaignEvent,
  CampaignState,
} from "@/convex/communications/campaignState";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";
import { scrubText } from "@/shared/scrub-text";

const DISPATCH_BATCH = 100;

const STALLED_BATCH_MS = 30 * 60 * 1000;

const QUEUED_RECONCILE_AFTER_MS = 60 * 60 * 1000;
const RECONCILE_BATCH = 100;

const SEND_INCOMPLETE_ERROR = "Send did not complete";

const EMAIL_RECORD_MISSING_ERROR = "Email record not found";

type DeliveryUpdate = { event: DeliveryEvent; error?: string };

async function applyDeliveryUpdate(
  ctx: MutationCtx,
  delivery: Doc<"emailDeliveries">,
  update: DeliveryUpdate,
): Promise<boolean> {
  const next = nextDeliveryStatus(delivery.status, update.event);

  if (next === null) return false;

  await ctx.db.patch("emailDeliveries", delivery._id, {
    status: next,
    error: update.error,
    updatedAt: Date.now(),
  });

  if (next === "failed") await notifyCampaignFailureOnce(ctx, delivery.campaignId);

  return true;
}

/** Create pending delivery rows for the next batch of Event Registrations and schedule `sendBatch`, or finalise the Campaign when done. */
export const dispatch = internalMutation({
  args: {
    campaignId: v.id("emailCampaigns"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { campaignId, cursor }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign) return;

    const now = Date.now();

    if (cursor === null) {
      const transition = await applyCampaignEvent(ctx, campaign, {
        type: "dispatch-started",
        now,
      });

      if (transition.outcome !== "applied") return;
    } else if (campaign.status !== "sending") {
      return;
    }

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

    const patch: Partial<Doc<"emailCampaigns">> = { updatedAt: now };

    if (cursor === null) {
      const event = await ctx.db.get("events", campaign.eventId);

      patch.dispatchedCount = 0;
      patch.recipientCount = event ? await countCampaignAudience(ctx, event) : 0;
    } else if (campaign.dispatchedCount === undefined) {
      patch.recipientCount = campaign.recipientCount + deliveryIds.length;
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

    await ctx.scheduler.runAfter(0, internal.communications.campaignSend.sendBatch, {
      campaignId,
      batchNumber,
      deliveryIds,
    });
  },
});

/** Estimate reachable Campaign recipients on an Event by subtracting matching suppressed addresses up to the configured scan caps, falling back to total Registrations when caps are exceeded. */
export async function countCampaignAudience(
  ctx: MutationCtx,
  event: Doc<"events">,
  suppressionCountLimit = CAMPAIGN_SUPPRESSION_COUNT_LIMIT,
  suppressedRegistrationCountLimit = CAMPAIGN_SUPPRESSED_REGISTRATION_COUNT_LIMIT,
): Promise<number> {
  const registrationTotal = countRegistrations(await readRegistrationCounts(ctx, event._id));

  const suppressions = await ctx.db.query("emailSuppressions").take(suppressionCountLimit + 1);

  if (suppressions.length > suppressionCountLimit) return registrationTotal;

  let suppressedRegistrations = 0;

  for (const suppression of suppressions) {
    const matches = await ctx.db
      .query("registrations")
      .withIndex("by_event_and_email", (q) =>
        q
          .eq("eventId", event._id)
          .eq("attendeeEmail", emailSuppressionAddress(suppression.address)),
      )
      .take(suppressedRegistrationCountLimit - suppressedRegistrations + 1);

    suppressedRegistrations += matches.length;

    if (suppressedRegistrations > suppressedRegistrationCountLimit) return registrationTotal;
  }

  return Math.max(0, registrationTotal - suppressedRegistrations);
}

/** Adds `handedOff` to the Campaign's `dispatchedCount` in one write, so watching queries re-run once per hand-off transaction rather than once per email. */
async function countHandedOffDeliveries(
  ctx: MutationCtx,
  campaignId: Id<"emailCampaigns">,
  handedOff: number,
) {
  if (handedOff === 0) return;

  const campaign = await ctx.db.get("emailCampaigns", campaignId);

  if (campaign?.dispatchedCount === undefined) return;

  await ctx.db.patch("emailCampaigns", campaignId, {
    dispatchedCount: campaign.dispatchedCount + handedOff,
  });
}

function dispatchedCampaignCount(campaign: Doc<"emailCampaigns">): number {
  return campaign.dispatchedCount ?? campaign.recipientCount;
}

async function continueOrFinish(
  ctx: MutationCtx,
  campaignId: Id<"emailCampaigns">,
  nextCursor: string | null,
) {
  if (nextCursor !== null) {
    await ctx.scheduler.runAfter(0, internal.communications.campaignDispatch.dispatch, {
      campaignId,
      cursor: nextCursor,
    });

    return;
  }

  const campaign = await ctx.db.get("emailCampaigns", campaignId);

  if (!campaign) return;

  const transition = await applyCampaignEvent(ctx, campaign, {
    type: "dispatch-finished",
    now: Date.now(),
  });

  if (transition.outcome !== "applied") return;

  const recipientCount = dispatchedCampaignCount(campaign);

  await ctx.db.patch("emailCampaigns", campaignId, { recipientCount });

  const event = await ctx.db.get("events", campaign.eventId);

  if (!event) return;

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind: "campaign.sent",
    event,
    campaign: { subject: campaign.subject, recipientCount },
    url: eventDashboardUrl(event._id, "communications"),
  });
}

async function notifyCampaignFailureOnce(
  ctx: MutationCtx,
  campaignId: Id<"emailCampaigns">,
): Promise<void> {
  const campaign = await ctx.db.get("emailCampaigns", campaignId);

  if (!campaign || campaign.failureNotifiedAt !== undefined) return;

  const event = await ctx.db.get("events", campaign.eventId);

  if (!event) return;

  await ctx.db.patch("emailCampaigns", campaignId, { failureNotifiedAt: Date.now() });

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind: "campaign.failed",
    event,
    campaign: { subject: campaign.subject, recipientCount: campaign.recipientCount },
    url: eventDashboardUrl(event._id, "communications"),
  });
}

type PendingDeliveryFailure = {
  error: string;
  missingRegistrationError?: string;
};

/** Fails `pending` deliveries, and returns how many of them had a Registration to email. */
async function failPendingDeliveries(
  ctx: MutationCtx,
  pending: Doc<"emailDeliveries">[],
  failure: PendingDeliveryFailure,
): Promise<number> {
  const missingRegistrationError = failure.missingRegistrationError;

  const registrations = missingRegistrationError
    ? await Promise.all(
        pending.map((delivery) => ctx.db.get("registrations", delivery.registrationId)),
      )
    : null;

  const now = Date.now();
  let emailsNotSent = 0;

  for (const [index, delivery] of pending.entries()) {
    const missingRegistration = registrations?.[index] === null && missingRegistrationError;

    await ctx.db.patch("emailDeliveries", delivery._id, {
      status: "failed",
      error: missingRegistration || failure.error,
      updatedAt: now,
    });

    if (!missingRegistration) emailsNotSent += 1;
  }

  const [firstPending] = pending;

  if (firstPending) await notifyCampaignFailureOnce(ctx, firstPending.campaignId);

  return emailsNotSent;
}

/**
 * Loads the deliveries of a finished batch that are still pending.
 *
 * Reads the Campaign's pending range of `by_campaign_and_status`, not each delivery, so a webhook updating a delivery that was handed off does not touch this read and make the mutation retry. Only the active batch has pending deliveries, so the range holds at most the batch.
 */
async function pendingBatchDeliveries(
  ctx: MutationCtx,
  campaignId: Id<"emailCampaigns">,
  deliveryIds: Id<"emailDeliveries">[],
): Promise<Doc<"emailDeliveries">[]> {
  const batch = new Set(deliveryIds);

  const pending = await ctx.db
    .query("emailDeliveries")
    .withIndex("by_campaign_and_status", (q) =>
      q.eq("campaignId", campaignId).eq("status", "pending"),
    )
    .order("desc")
    .take(deliveryIds.length);

  return pending.filter((delivery) => batch.has(delivery._id));
}

async function runCampaignEffect(
  ctx: MutationCtx,
  campaign: Doc<"emailCampaigns">,
  effect: CampaignEffect,
): Promise<void> {
  switch (effect.type) {
    case "cancelScheduledDispatch":
      if (campaign.dispatchFunctionId) await ctx.scheduler.cancel(campaign.dispatchFunctionId);

      return;
    case "startDispatch":
      await ctx.scheduler.runAfter(0, internal.communications.campaignDispatch.dispatch, {
        campaignId: campaign._id,
        cursor: null,
      });

      return;
    case "settleBatch": {
      const pending = await pendingBatchDeliveries(ctx, campaign._id, effect.deliveryIds);

      const emailsNotSent = await failPendingDeliveries(ctx, pending, {
        error: SEND_INCOMPLETE_ERROR,
        missingRegistrationError: "Participant no longer registered",
      });

      if (emailsNotSent > 0) {
        writeLog(
          "error",
          "Campaign emails were not sent before their batch ended. Find the failed emails on the campaign's page and contact those participants again.",
          { campaignId: campaign._id, emailsNotSent },
        );
      }

      return;
    }

    case "continueDispatch":
      await continueOrFinish(ctx, campaign._id, effect.nextCursor);

      return;
    default:
      return casesHandled(effect);
  }
}

/** An Admin's request to send a scheduled Campaign now or cancel it; a Campaign that is no longer scheduled refuses it. */
type CampaignChangeRequest = Extract<
  CampaignEvent,
  { type: "send-requested" | "cancellation-requested" }
>;

type CommittedCampaignTransition = CommittedTransition<
  CampaignState,
  Partial<Doc<"emailCampaigns">>,
  CampaignEffect
>;

async function commitCampaignEvent(
  ctx: MutationCtx,
  campaign: Doc<"emailCampaigns">,
  event: CampaignEvent,
): Promise<Result.Result<CommittedCampaignTransition, TransitionRejectedError>> {
  return await commitTransition(
    transitionCampaign(deriveCampaignState(campaign), event),
    async (fields) => await ctx.db.patch("emailCampaigns", campaign._id, fields),
    async (effect) => await runCampaignEffect(ctx, campaign, effect),
  );
}

/**
 * Derive the Campaign state, apply a dispatch `event` to the database, and execute any resulting dispatch or batch-settlement effects.
 *
 * @throws {Error} A defect if the Campaign refuses the event; dispatch events are never refused.
 */
async function applyCampaignEvent(
  ctx: MutationCtx,
  campaign: Doc<"emailCampaigns">,
  event: Exclude<CampaignEvent, CampaignChangeRequest>,
): Promise<CommittedCampaignTransition> {
  const committed = await commitCampaignEvent(ctx, campaign, event);

  if (Result.isFailure(committed)) return shouldNeverHappen(committed.failure.reason);

  return committed.success;
}

/**
 * Apply an Admin's request to send a scheduled Campaign now or cancel it.
 *
 * @returns `TransitionRejectedError` without writing when the Campaign is no longer scheduled.
 */
export async function requestCampaignChange(
  ctx: MutationCtx,
  campaign: Doc<"emailCampaigns">,
  request: CampaignChangeRequest,
): Promise<Result.Result<CommittedCampaignTransition, TransitionRejectedError>> {
  return await commitCampaignEvent(ctx, campaign, request);
}

/** Mark the active Campaign batch as finished so any pending deliveries are settled and dispatch continues or completes. */
export const finishCampaignBatch = internalMutation({
  args: { campaignId: v.id("emailCampaigns"), batchNumber: v.number() },
  handler: async (ctx, { campaignId, batchNumber }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    if (!campaign || campaign.activeBatch?.number !== batchNumber) return;

    await applyCampaignEvent(ctx, campaign, {
      type: "batch-finished",
      now: Date.now(),
      batch: campaign.activeBatch,
    });
  },
});

/**
 * Resume a stalled Campaign batch by scheduling `sendBatch` again, or finish the batch if it already stalled once after resuming.
 *
 * Skips a Campaign updated within the stall window, because an earlier sweep may have resumed the batch after this call was scheduled.
 * Resuming cannot email anyone twice, even if the first `sendBatch` is still running: a hand-off only takes a pending delivery, and moves it on in the same transaction.
 */
export const recoverCampaignBatch = internalMutation({
  args: { campaignId: v.id("emailCampaigns"), batchNumber: v.number() },
  handler: async (ctx, { campaignId, batchNumber }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);
    const batch = campaign?.activeBatch;

    if (!campaign || batch?.number !== batchNumber) return;

    const now = Date.now();

    if (campaign.updatedAt >= now - STALLED_BATCH_MS) return;

    if (batch.resumed) {
      await applyCampaignEvent(ctx, campaign, { type: "batch-finished", now, batch });

      return;
    }

    await ctx.db.patch("emailCampaigns", campaignId, {
      activeBatch: { ...batch, resumed: true },
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.communications.campaignSend.sendBatch, {
      campaignId,
      batchNumber,
      deliveryIds: batch.deliveryIds,
    });
  },
});

/** Load Campaign template content, Event branding, Participant Field options, and pending Registration recipients for a send batch, returning `null` if any parent record is missing. */
export const batchSendData = internalQuery({
  args: {
    campaignId: v.id("emailCampaigns"),
    deliveryIds: v.array(v.id("emailDeliveries")),
  },
  handler: async (ctx, { campaignId, deliveryIds }) => {
    const campaign = await ctx.db.get("emailCampaigns", campaignId);

    const bodyRow = campaign
      ? await ctx.db
          .query("emailCampaignBodies")
          .withIndex("by_campaign", (q) => q.eq("campaignId", campaignId))
          .unique()
      : null;

    const event = campaign ? await ctx.db.get("events", campaign.eventId) : null;
    const org = event ? await ctx.db.get("organizations", event.orgId) : null;

    if (!campaign || !bodyRow || !event || !org) return null;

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

    const liveFields = await listParticipantFields(ctx, campaign.eventId);
    const optionsByFieldId = new Map(liveFields.map((field) => [field._id, field.options]));

    return {
      subject: campaign.subject,
      body: bodyRow.body,
      fields: campaign.fields.map((field) =>
        Object.assign(field, { options: optionsByFieldId.get(field._id) }),
      ),
      eventName: event.name,
      contactEmail: event.contactEmail ?? null,
      brand: await emailBrandFor(ctx, org),
      recipients,
    };
  },
});

/** A Campaign email rendered for one pending delivery, ready to hand off. */
const renderedCampaignEmail = v.object({
  deliveryId: v.id("emailDeliveries"),
  toAddress: v.string(),
  subject: v.string(),
  html: v.string(),
  replyTo: v.union(v.string(), v.null()),
});

type RenderedCampaignEmail = Infer<typeof renderedCampaignEmail>;

/** What handing off one rendered email did: `handed-off` counts toward the Campaign, `stale` means the address changed and the email must be rendered again. */
type HandOffOutcome = "handed-off" | "settled" | "stale";

/** Hands off a rendered Campaign email for one pending delivery, marking it `suppressed` or `failed` (if the Registration was removed or the send was refused), or returning `stale` without a write if the email changed. */
async function handOffCampaignEmail(
  ctx: MutationCtx,
  args: RenderedCampaignEmail,
): Promise<HandOffOutcome> {
  const delivery = await ctx.db.get("emailDeliveries", args.deliveryId);

  if (!delivery) return "settled";

  const queuedStatus = nextDeliveryStatus(delivery.status, "queued");

  if (queuedStatus === null) return "settled";

  const registration = await ctx.db.get("registrations", delivery.registrationId);

  if (!registration) {
    await applyDeliveryUpdate(ctx, delivery, {
      event: "failed",
      error: "Participant no longer registered",
    });

    return "settled";
  }

  if (registration.attendeeEmail !== args.toAddress) return "stale";

  const sent = await sendEmail(ctx, {
    to: args.toAddress,
    replyTo: args.replyTo,
    subject: args.subject,
    html: args.html,
    seed: { purpose: "campaign-delivery", deliveryId: delivery._id },
  });

  if (Result.isFailure(sent)) {
    writeLog(
      "error",
      "Campaign email could not be queued. Check the logged reason and the Resend dashboard.",
      {
        campaignId: delivery.campaignId,
        deliveryId: delivery._id,
        operation: sent.failure.operation,
        reason: sent.failure.reason,
      },
    );

    await applyDeliveryUpdate(ctx, delivery, {
      event: "failed",
      error: Match.valueTags(sent.failure, {
        EmailConfigError: () => "Email delivery is not configured",
        ResendProviderRejectedError: () => "Send failed",
      }),
    });

    return "settled";
  }

  const now = Date.now();

  if ("suppressed" in sent.success) {
    await ctx.db.patch("emailDeliveries", delivery._id, {
      status: "suppressed",
      toAddress: args.toAddress,
      error: emailSuppressionMessage(sent.success.suppressed),
      updatedAt: now,
    });

    return "settled";
  }

  await ctx.db.patch("emailDeliveries", delivery._id, {
    status: queuedStatus,
    toAddress: args.toAddress,
    ...sent.success,
    updatedAt: now,
  });

  return "handed-off";
}

/**
 * Hand off rendered Campaign emails for pending deliveries in one transaction, and add the handed-off ones to the Campaign's `dispatchedCount` with one write.
 *
 * A delivery that is no longer pending is skipped, so a retried call sends nothing twice.
 *
 * @returns The deliveries whose Participant's address changed since rendering, to render again.
 */
export const enqueueDeliveries = internalMutation({
  args: { campaignId: v.id("emailCampaigns"), emails: v.array(renderedCampaignEmail) },
  handler: async (ctx, { campaignId, emails }) => {
    const staleDeliveryIds: Id<"emailDeliveries">[] = [];
    let handedOff = 0;

    for (const email of emails) {
      const outcome = await handOffCampaignEmail(ctx, email);

      switch (outcome) {
        case "handed-off":
          handedOff += 1;
          break;
        case "stale":
          staleDeliveryIds.push(email.deliveryId);
          break;
        case "settled":
          break;
        default:
          casesHandled(outcome);
      }
    }

    await countHandedOffDeliveries(ctx, campaignId, handedOff);

    return { staleDeliveryIds };
  },
});

/**
 * Hand off one rendered Campaign email, for a `sendBatch` action that was already running when `enqueueDeliveries` was deployed: it keeps its old code but calls the deployed mutations, so without this its remaining emails would fail.
 *
 * Delete this once a release containing `enqueueDeliveries` has been deployed.
 */
export const enqueueDelivery = internalMutation({
  args: renderedCampaignEmail.fields,
  handler: async (ctx, email) => {
    const outcome = await handOffCampaignEmail(ctx, email);

    if (outcome === "stale") return { kind: "stale" as const };

    if (outcome === "handed-off") {
      const delivery = await ctx.db.get("emailDeliveries", email.deliveryId);

      if (delivery) await countHandedOffDeliveries(ctx, delivery.campaignId, 1);
    }

    return { kind: "done" as const };
  },
});

/** Transition any still-pending deliveries in `deliveryIds` to `failed` with `error` and notify once per Campaign. */
export const failDeliveries = internalMutation({
  args: { deliveryIds: v.array(v.id("emailDeliveries")), error: v.string() },
  handler: async (ctx, { deliveryIds, error }) => {
    const deliveries = await Promise.all(
      deliveryIds.map((deliveryId) => ctx.db.get("emailDeliveries", deliveryId)),
    );

    const pending = deliveries.filter(
      (delivery): delivery is Doc<"emailDeliveries"> =>
        delivery !== null && delivery.status === "pending",
    );

    await failPendingDeliveries(ctx, pending, { error });
  },
});

function deliveryUpdateFromEvent(event: EmailEvent): DeliveryUpdate | null {
  switch (event.type) {
    case "email.sent":
      return { event: "sent" };
    case "email.delivered":
      return { event: "delivered" };
    case "email.bounced":
      return { event: "bounced", error: event.data.bounce.message };
    case "email.complained":
      return { event: "complained" };
    case "email.failed":
      return { event: "failed", error: event.data.failed.reason };
    case "email.delivery_delayed":
    case "email.opened":
    case "email.clicked":
      return null;
    default:
      return casesHandled(event);
  }
}

async function findDeliveryForEmail(ctx: MutationCtx, sent: EmailHandle) {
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

/** Record address suppression on a permanent bounce or complaint and update the matching Campaign delivery or Notification email status from a provider email event. */
export async function recordEmailEvent(ctx: MutationCtx, sent: EmailHandle, event: EmailEvent) {
  await recordEmailSuppression(ctx, sent, event);

  if (event.type === "email.failed") {
    writeLog(
      "error",
      "Resend accepted an email but could not send it. Check the logged reason and find resendId in the Resend dashboard.",
      { ...sent, resendId: event.data.email_id, reason: scrubText(event.data.failed.reason) },
    );
  }

  const delivery = await findDeliveryForEmail(ctx, sent);
  const update = deliveryUpdateFromEvent(event);

  if (delivery) {
    if (update) await applyDeliveryUpdate(ctx, delivery, update);

    return;
  }

  await applyNotificationEmailDeliveryEvent(ctx, sent, event);
}

/** Webhook handler that forwards Resend email lifecycle events to `recordEmailEvent`. */
export const handleEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  handler: async (ctx, { id, event }) => {
    await recordEmailEvent(ctx, { resendEmailId: id }, event);
  },
});

function deliveryUpdateFromStatus(status: EmailStatus): DeliveryUpdate | null {
  if (status.complained) return { event: "complained" };

  switch (status.status) {
    case "failed":
      return { event: "failed", error: status.errorMessage ?? "Send failed" };
    case "cancelled":
      return { event: "failed", error: "Send was cancelled" };
    case "bounced":
      return { event: "bounced", error: status.errorMessage ?? undefined };
    case "delivered":
      return { event: "delivered" };
    case "sent":
      return { event: "sent" };
    case "waiting":
    case "queued":
    case "delivery_delayed":
      return null;
    default:
      return casesHandled(status.status);
  }
}

/** Fails a queued delivery whose email cannot be looked up, so nothing will ever say whether it arrived. */
function lostEmailUpdate(delivery: Doc<"emailDeliveries">, error: string): DeliveryUpdate {
  writeLog(
    "error",
    "Lost track of a campaign email because its email record is missing. Check in the Resend dashboard whether it was sent.",
    { campaignId: delivery.campaignId, deliveryId: delivery._id },
  );

  return { event: "failed", error };
}

async function deliveryUpdateFromEmail(
  ctx: MutationCtx,
  delivery: Doc<"emailDeliveries">,
): Promise<DeliveryUpdate | null> {
  if (delivery.resendEmailId) {
    const status = await getEmailStatus(ctx, delivery.resendEmailId);

    return status
      ? deliveryUpdateFromStatus(status)
      : lostEmailUpdate(delivery, EMAIL_RECORD_MISSING_ERROR);
  }

  if (delivery.devOutboxId) {
    const email = await ctx.db.get("devOutbox", delivery.devOutboxId);

    if (!email) return lostEmailUpdate(delivery, EMAIL_RECORD_MISSING_ERROR);

    return email.status === "queued" ? null : { event: email.status };
  }

  return lostEmailUpdate(delivery, SEND_INCOMPLETE_ERROR);
}

/** Poll Resend or the local dev outbox for Campaign deliveries stuck in `queued` past the reconciliation threshold and reschedule if another batch remains. */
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

    let deliveriesUpdated = 0;

    for (const delivery of stale) {
      const update = await deliveryUpdateFromEmail(ctx, delivery);
      const applied = update ? await applyDeliveryUpdate(ctx, delivery, update) : false;

      if (applied) deliveriesUpdated += 1;
      else await ctx.db.patch("emailDeliveries", delivery._id, { updatedAt: now });
    }

    logSweep("Updated queued campaign emails from their email records", { deliveriesUpdated });

    if (stale.length === RECONCILE_BATCH) {
      await ctx.scheduler.runAfter(
        0,
        internal.communications.campaignDispatch.reconcileQueuedDeliveries,
        {},
      );
    }
  },
});

/**
 * Recover active Campaign batches whose `sending` state has not updated within the stall window, so their unsent emails go out and dispatch can continue.
 *
 * Pages through every stalled Campaign, scheduling itself for the next page, so Campaigns it skips because they have no active batch cannot hide the ones behind them. Each batch is recovered in its own transaction, because finishing a page of full batches exceeds Convex's transaction limits and one that fails must not stop the others.
 */
export const recoverStalledCampaigns = internalMutation({
  args: { cutoff: v.optional(v.number()), cursor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const cutoff = args.cutoff ?? Date.now() - STALLED_BATCH_MS;

    const sending = await ctx.db
      .query("emailCampaigns")
      .withIndex("by_status_and_updated_at", (q) =>
        q.eq("status", "sending").lt("updatedAt", cutoff),
      )
      .paginate({ numItems: RECONCILE_BATCH, cursor: args.cursor ?? null });

    let campaignsScheduled = 0;

    for (const campaign of sending.page) {
      if (!campaign.activeBatch) continue;

      await ctx.scheduler.runAfter(
        0,
        internal.communications.campaignDispatch.recoverCampaignBatch,
        { campaignId: campaign._id, batchNumber: campaign.activeBatch.number },
      );
      campaignsScheduled += 1;
    }

    logSweep("Scheduled recovery of stalled campaigns", { campaignsScheduled });

    if (!sending.isDone) {
      await ctx.scheduler.runAfter(
        0,
        internal.communications.campaignDispatch.recoverStalledCampaigns,
        { cutoff, cursor: sending.continueCursor },
      );
    }
  },
});

import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { applyCheckoutEvent } from "@/convex/checkouts/transitions";
import { v, ConvexError } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import type { Doc } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { memberMutation } from "@/convex/lib/functions";
import { assertEventLifecycle, requireEventWithMembership } from "@/convex/lib/events";
import { eventStatusTransition } from "@/shared/event-status";
import { eventStatusFields } from "@/convex/events/edit";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import {
  countWaitlistEmailsToQueue,
  readWaitlistOpening,
  tellWaitlistOfOpening,
} from "@/convex/lib/waitlistEmails";
import { cancelEmail } from "@/convex/lib/resend";
import { writeLog } from "@/convex/lib/log";
import { errorLogFields } from "@/shared/error-log-fields";
import { deleteCheckInCounts } from "@/convex/lib/checkInCounts";
import { deleteRegistrationCounts } from "@/convex/lib/registrationCounts";
import { countRegistrationDays } from "@/convex/lib/registrationDays";
import { deleteEventRevenue } from "@/convex/checkouts/revenue";
import { eventStatus } from "@/convex/tables/events";
import { isStorageInUse } from "@/convex/lib/storageReferences";
import { deleteEventImageUpload, deleteUnusedEventImage } from "@/convex/lib/eventImages";

/** Transitions an Event from an expected `from` status to a legal target status, queues Waitlist emails when opening, schedules notifications, and returns the queued count. */
export const setStatus = memberMutation({
  permission: "events:manage",
  audit: { action: "Changed event status", table: "events" },
  args: { eventId: v.id("events"), from: eventStatus, status: eventStatus },
  handler: async (ctx, { eventId, from, status }) => {
    const event = await requireEventWithMembership(ctx, eventId);
    assertEventLifecycle(event);

    if (event.status !== from) {
      throw new ConvexError(
        `This event's status is now ${event.status}, not ${from}. Check it and try again.`,
      );
    }

    const transition = eventStatusTransition(event.status, status);

    if (transition.kind === "illegal") {
      throw new ConvexError(
        `Cannot change event status from ${transition.from} to ${transition.to}. Choose a status this event can move to.`,
      );
    }

    if (transition.kind === "unchanged") {
      throw new ConvexError(
        `Event is already ${transition.status}. Check its current status and leave it unchanged if that is the status you intended.`,
      );
    }

    const now = Date.now();

    const publishes =
      transition.event === "publish-to-waitlist" || transition.event === "publish-open";

    const patch = {
      ...eventStatusFields(transition.to, event.previewToken),
      publishedAt: publishes ? now : event.publishedAt,
      updatedAt: now,
    };

    await ctx.db.patch("events", eventId, patch);

    const updated = { ...event, ...patch };
    let emailsQueued = 0;

    if (transition.to === "open") {
      emailsQueued = await countWaitlistEmailsToQueue(ctx, updated, now);
      await tellWaitlistOfOpening(ctx, updated, "registration-opened");
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.registration_opened",
        event: updated,
        previousStatus: transition.from,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    if (transition.to === "closed") {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.closed",
        event: updated,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    if (publishes) {
      await scheduleEventNotification(ctx, {
        orgId: updated.orgId,
        kind: "event.published",
        event: updated,
        url: eventDashboardUrl(eventId, "settings"),
      });
    }

    return { emailsQueued };
  },
});

/** Marks an Event as deleting (`deletingAt`) and schedules asynchronous cascade deletion if deletion has not already started. */
export const remove = memberMutation({
  permission: "events:manage",
  audit: { action: "Requested event deletion", table: "events" },
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventWithMembership(ctx, eventId);

    if (event.deletingAt !== undefined) return;

    await ctx.db.patch("events", eventId, { deletingAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.events.lifecycle.cascadeDelete, { eventId });
  },
});

async function cancelQueuedDelivery(ctx: MutationCtx, delivery: Doc<"emailDeliveries">) {
  if (delivery.status !== "queued" || !delivery.resendEmailId) return;

  const cancelled = await cancelEmail(ctx, delivery.resendEmailId);

  if (Result.isFailure(cancelled)) {
    Match.valueTags(cancelled.failure, {
      EmailAlreadySentError: () => {},
      ResendProviderRejectedError: (error) => {
        writeLog(
          "error",
          "Could not cancel a queued email while deleting an event because its email record was not found. Check the logged resendEmailId against the Convex Resend component's email queue.",
          {
            deliveryId: delivery._id,
            resendEmailId: error.emailId,
            operation: error.operation,
            reason: error.reason,
            ...errorLogFields(error.cause),
          },
        );
      },
    });
  }
}

const DELETE_BATCH = 100;

/** Internal mutation that batch-deletes an Event and its dependent records, supersedes pending Checkouts and keeps every Checkout with a `deletedEvent` snapshot, and re-schedules itself until cleanup finishes. */
export const cascadeDelete = internalMutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event) return;

    if (event.deletingAt === undefined)
      await ctx.db.patch("events", eventId, { deletingAt: Date.now() });

    const regs = await ctx.db
      .query("registrations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(regs.map((reg) => ctx.db.delete("registrations", reg._id)));

    await countRegistrationDays(ctx, event.orgId, regs, -1);

    const tickets = await ctx.db
      .query("tickets")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(tickets.map((ticket) => ctx.db.delete("tickets", ticket._id)));

    const fields = await ctx.db
      .query("participantFields")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(fields.map((field) => ctx.db.delete("participantFields", field._id)));

    const discountCodes = await ctx.db
      .query("discountCodes")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(discountCodes.map((code) => ctx.db.delete("discountCodes", code._id)));

    const waitlistEntries = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(waitlistEntries.map((entry) => ctx.db.delete("waitlistEntries", entry._id)));

    const checkoutSessions = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_deleted_org", (q) =>
        q.eq("eventId", eventId).eq("deletedEvent.orgId", undefined),
      )
      .take(DELETE_BATCH);

    for (const checkout of checkoutSessions) {
      if (checkout.status === "pending") {
        await applyCheckoutEvent(ctx, checkout, { type: "checkout-superseded", now: Date.now() });
      } else if (
        checkout.status === "expired" &&
        checkout.stripeSessionId &&
        checkout.stripeExpiresAt * 1000 > Date.now()
      ) {
        await ctx.scheduler.runAfter(0, internal.checkouts.actions.expireSupersededSession, {
          stripeSessionId: checkout.stripeSessionId,
          stripeExpiresAt: checkout.stripeExpiresAt,
        });
      }

      await ctx.db.patch("checkoutSessions", checkout._id, {
        deletedEvent: { orgId: event.orgId, name: event.name, contactEmail: event.contactEmail },
        fieldValues: {},
      });
    }

    const sponsorUploads = await ctx.db
      .query("badgeSponsorLogoUploads")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      sponsorUploads.map(async (upload) => {
        if (upload.pendingStorageId) {
          await ctx.storage.delete(upload.pendingStorageId);
        }

        await ctx.db.delete("badgeSponsorLogoUploads", upload._id);
      }),
    );

    const imageUploads = await ctx.db
      .query("eventImageUploads")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    for (const upload of imageUploads) await deleteEventImageUpload(ctx, upload);

    const badgeTemplate = await ctx.db
      .query("badgeTemplates")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();

    if (badgeTemplate && sponsorUploads.length < DELETE_BATCH) {
      await Promise.all(
        badgeTemplate.sponsorLogos.map(async (logo) => {
          if (!(await isStorageInUse(ctx, logo.storageId))) {
            await ctx.storage.delete(logo.storageId);
          }
        }),
      );
      await ctx.db.delete("badgeTemplates", badgeTemplate._id);
    }

    const campaigns = await ctx.db
      .query("emailCampaigns")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      campaigns.map(async (campaign) => {
        if (campaign.status === "scheduled" && campaign.dispatchFunctionId) {
          await ctx.scheduler.cancel(campaign.dispatchFunctionId);
        }

        await ctx.db.delete("emailCampaigns", campaign._id);
      }),
    );

    const campaignBodies = await ctx.db
      .query("emailCampaignBodies")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(campaignBodies.map((body) => ctx.db.delete("emailCampaignBodies", body._id)));

    const deliveries = await ctx.db
      .query("emailDeliveries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(deliveries.map((delivery) => cancelQueuedDelivery(ctx, delivery)));
    await Promise.all(deliveries.map((delivery) => ctx.db.delete("emailDeliveries", delivery._id)));

    const confirmationResends = await ctx.db
      .query("confirmationResends")
      .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId))
      .take(DELETE_BATCH);

    await Promise.all(
      confirmationResends.map((resend) => ctx.db.delete("confirmationResends", resend._id)),
    );

    if (
      regs.length === DELETE_BATCH ||
      campaigns.length === DELETE_BATCH ||
      campaignBodies.length === DELETE_BATCH ||
      deliveries.length === DELETE_BATCH ||
      confirmationResends.length === DELETE_BATCH ||
      tickets.length === DELETE_BATCH ||
      fields.length === DELETE_BATCH ||
      discountCodes.length === DELETE_BATCH ||
      waitlistEntries.length === DELETE_BATCH ||
      checkoutSessions.length === DELETE_BATCH ||
      sponsorUploads.length === DELETE_BATCH ||
      imageUploads.length === DELETE_BATCH
    ) {
      await ctx.scheduler.runAfter(0, internal.events.lifecycle.cascadeDelete, { eventId });

      return;
    }

    await deleteEventRevenue(ctx, eventId);
    await deleteCheckInCounts(ctx, eventId);
    await deleteRegistrationCounts(ctx, eventId);
    const waitlistOpening = await readWaitlistOpening(ctx, eventId);

    if (waitlistOpening) await ctx.db.delete("waitlistOpenings", waitlistOpening._id);
    await ctx.db.delete("events", eventId);

    await deleteUnusedEventImage(ctx, event);
  },
});

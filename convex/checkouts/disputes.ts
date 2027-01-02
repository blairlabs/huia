import { addRegistrationCounts, readIsEventFull } from "@/convex/lib/registrationCounts";
import { paginationOptsValidator } from "convex/server";
import { paginator } from "convex-helpers/server/pagination";
import { zodToConvex } from "convex-helpers/server/zod4";
import { advancesDisputeStatus } from "@/shared/payment-disputes";
import { paymentDisputeStatus } from "@/convex/tables/checkouts";
import { v, ConvexError } from "convex/values";
import { internal } from "@/convex/_generated/api";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { Doc } from "@/convex/_generated/dataModel";
import { requireEventWithMembership } from "@/convex/lib/events";
import { memberMutation, memberQuery } from "@/convex/lib/functions";
import { notifyCapacityChange } from "@/convex/lib/capacityChange";
import { ticketForRegistration } from "@/convex/lib/registrations";
import { assertTablePageSize, paginateToExactEnd } from "@/convex/lib/tablePages";
import { writeLog } from "@/convex/lib/log";
import { applyLostDisputes } from "@/convex/checkouts/revenue";
import { currentDispute } from "@/convex/payments";
import schema from "@/convex/schema";
import { CURRENCY_CODE } from "@/shared/money";
import { sortOrderSchema } from "@/shared/table-page";
import { zonedWallClockToInstant } from "@/shared/time-zone";
import { earliestTicketCheckInAt } from "@/shared/check-in-sessions";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";

async function canDecideDispute(
  ctx: QueryCtx,
  dispute: Doc<"paymentDisputes"> | null,
): Promise<boolean> {
  if (!dispute?.checkoutId || dispute.status !== "won") return false;
  const checkoutId = dispute.checkoutId;

  const blocking = await Promise.all(
    (
      [
        "needs_response",
        "under_review",
        "appeal_needs_response",
        "appeal_under_review",
        "lost",
      ] as const
    ).map((status) =>
      ctx.db
        .query("paymentDisputes")
        .withIndex("by_checkout_and_status_and_updated_at", (q) =>
          q.eq("checkoutId", checkoutId).eq("status", status),
        )
        .first(),
    ),
  );

  return blocking.every((record) => record === null);
}

function paymentCheckoutMatch(checkout: Doc<"checkoutSessions">) {
  return {
    checkoutId: checkout._id,
    settled: checkout.status === "completed" || checkout.status === "refunded",
    refundRevision: checkout.refundRevision ?? 0,
  };
}

/**
 * Looks up a Checkout by Stripe PaymentIntent ID first, falling back to Stripe Checkout session
 * ID. Reports whether it is already completed or refunded, and the `refundRevision` to pass back to
 * `recordRefundedTotal`; returns `null` when neither matches.
 */
export const findPaymentCheckout = internalQuery({
  args: { stripePaymentIntentId: v.optional(v.string()), stripeSessionId: v.optional(v.string()) },
  returns: v.union(
    v.object({
      checkoutId: v.id("checkoutSessions"),
      settled: v.boolean(),
      refundRevision: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    if (args.stripePaymentIntentId) {
      const checkout = await ctx.db
        .query("checkoutSessions")
        .withIndex("by_stripe_payment_intent", (q) =>
          q.eq("stripePaymentIntentId", args.stripePaymentIntentId),
        )
        .unique();

      if (checkout) return paymentCheckoutMatch(checkout);
    }

    if (!args.stripeSessionId) return null;

    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", args.stripeSessionId))
      .unique();

    return checkout ? paymentCheckoutMatch(checkout) : null;
  },
});

async function changeTicketValidity(
  ctx: MutationCtx,
  ticket: Doc<"tickets">,
  event: Doc<"events">,
  restriction: Doc<"tickets">["restriction"],
  transitionId: string,
) {
  if (
    ticket.restriction?.kind === restriction?.kind &&
    ticket.restriction?.disputeId === restriction?.disputeId
  )
    return;
  const now = Date.now();
  await ctx.db.patch("tickets", ticket._id, { restriction, updatedAt: now });

  if (ticket.restriction?.kind === restriction?.kind) return;

  const org = await ctx.db.get("organizations", event.orgId);

  const beforeStart =
    event.startDate === undefined ||
    (org !== null &&
      zonedWallClockToInstant(event.startDate + (event.startTime ?? 0) * 60_000, org.timeZone) >
        now);

  if (restriction?.kind === "void" && beforeStart) {
    const registration = await ctx.db.get("registrations", ticket.registrationId);

    if (registration && registration.capacityReleasedAt === undefined) {
      await ctx.db.patch("registrations", registration._id, { capacityReleasedAt: now });

      const wasFull = await readIsEventFull(ctx, event);

      await addRegistrationCounts(ctx, event._id, {
        registeredCount: -1,
        releasedRegistrationCount: 1,
      });
      await notifyCapacityChange(ctx, event, wasFull);
    }
  }

  await ctx.scheduler.runAfter(0, internal.communications.emails.sendTicketValidity, {
    accessToken: ticket.accessToken,
    status: restriction?.kind ?? "active",
    transitionId,
  });
}

async function findDispute(ctx: QueryCtx, stripeDisputeId: string) {
  return await ctx.db
    .query("paymentDisputes")
    .withIndex("by_stripe_dispute_id", (q) => q.eq("stripeDisputeId", stripeDisputeId))
    .unique();
}

/** Returns how many times `recordDispute` has handled a Payment dispute, to pass back as `expectedRevision`. */
export const disputeRevision = internalQuery({
  args: { stripeDisputeId: v.string() },
  returns: v.number(),
  handler: async (ctx, { stripeDisputeId }) =>
    (await findDispute(ctx, stripeDisputeId))?.revision ?? 0,
});

/**
 * Upserts a Payment dispute for a Checkout, suspending the Ticket (or voiding it when lost),
 * taking a lost dispute off the Event's revenue, and notifying the Organisation;
 * ignores updates that do not advance a linked dispute's status.
 *
 * @returns `stale` without writing when another update was handled since `expectedRevision` was read, so the caller must read the dispute from Stripe again.
 */
export const recordDispute = internalMutation({
  args: {
    stripeDisputeId: v.string(),
    stripePaymentIntentId: v.optional(v.string()),
    checkoutId: v.union(v.id("checkoutSessions"), v.null()),
    status: paymentDisputeStatus,
    amountCents: v.number(),
    expectedRevision: v.optional(v.number()),
  },
  returns: v.union(v.null(), v.literal("stale")),
  handler: async (ctx, args) => {
    const existing = await findDispute(ctx, args.stripeDisputeId);
    const revision = existing?.revision ?? 0;

    if (args.expectedRevision !== undefined && args.expectedRevision !== revision) return "stale";

    if (existing?.checkoutId && !advancesDisputeStatus(existing.status, args.status)) {
      await ctx.db.patch("paymentDisputes", existing._id, { revision: revision + 1 });

      return null;
    }

    const checkoutId = args.checkoutId ?? existing?.checkoutId;
    const checkout = checkoutId ? await ctx.db.get("checkoutSessions", checkoutId) : null;

    const fields = {
      stripeDisputeId: args.stripeDisputeId,
      stripePaymentIntentId: args.stripePaymentIntentId,
      checkoutId,
      status: args.status,
      amountCents: args.amountCents,
      revision: revision + 1,
      updatedAt: Date.now(),
    };

    const disputeId = existing?._id ?? (await ctx.db.insert("paymentDisputes", fields));

    if (existing) await ctx.db.patch("paymentDisputes", disputeId, fields);

    if (!checkoutId) {
      writeLog(
        "error",
        "Stripe dispute has no matching checkout. Check in the Stripe dashboard whether the disputed payment belongs to Huia.",
        { stripeDisputeId: args.stripeDisputeId },
      );

      return null;
    }

    if (!checkout) return null;

    await ctx.db.patch("checkoutSessions", checkoutId, {
      disputed: true,
      stripePaymentIntentId: args.stripePaymentIntentId ?? checkout.stripePaymentIntentId,
    });
    await applyLostDisputes(ctx, checkout);

    const event = await ctx.db.get("events", checkout.eventId);

    const notificationOrgId = event?.orgId ?? checkout.deletedEvent?.orgId;

    if (!notificationOrgId) return null;

    const registrationId =
      checkout.detail.kind === "completed" ? checkout.detail.registrationId : null;

    const ticket = registrationId ? await ticketForRegistration(ctx, registrationId) : null;

    if (ticket && event && ticket.restriction?.kind !== "void") {
      const restriction = {
        kind: args.status === "lost" ? ("void" as const) : ("suspended" as const),
        disputeId,
      };

      await changeTicketValidity(
        ctx,
        ticket,
        event,
        restriction,
        `${args.stripeDisputeId}:${args.status}`,
      );
    }

    const validSessionIds = event
      ? new Set(event.checkInSessions.map((session) => session.id))
      : undefined;

    const checkedInAt =
      existing?.checkedInAt ??
      (ticket ? earliestTicketCheckInAt(ticket.checkIns, validSessionIds) : null);

    if (existing?.checkedInAt === undefined && checkedInAt !== null) {
      await ctx.db.patch("paymentDisputes", disputeId, { checkedInAt });
    }

    await scheduleEventNotification(ctx, {
      orgId: notificationOrgId,
      kind: "payment.disputed",
      event: event ?? undefined,
      eventName: checkout.deletedEvent?.name,
      person: checkout.attendeeName,
      amountCents: args.amountCents,
      dispute: {
        status: args.status,
        checkedInAt,
        stripeUrl: `https://dashboard.stripe.com/disputes/${args.stripeDisputeId}`,
      },
      url: event ? eventDashboardUrl(event._id, "participants") : undefined,
    });

    return null;
  },
});

/**
 * Restores or permanently voids a Suspended Ticket once its Payment dispute has closed as won with
 * no other active or lost disputes on the Checkout.
 */
export const decideDisputedTicket = memberMutation({
  permission: "participants:manage",
  audit: { action: "Resolved disputed ticket", table: "tickets" },
  args: { ticketId: v.id("tickets"), decision: v.union(v.literal("restore"), v.literal("void")) },
  returns: v.null(),
  handler: async (ctx, { ticketId, decision }) => {
    const ticket = await ctx.db.get("tickets", ticketId);

    if (!ticket)
      throw new ConvexError("Ticket not found. Reload the page and check it still exists.");
    const event = await requireEventWithMembership(ctx, ticket.eventId);

    if (ticket.restriction?.kind !== "suspended")
      throw new ConvexError(
        "Only a suspended ticket can be restored or voided. Reload the page to see the ticket's current status.",
      );
    const dispute = await ctx.db.get("paymentDisputes", ticket.restriction.disputeId);

    if (!(await canDecideDispute(ctx, dispute)))
      throw new ConvexError(
        "The dispute must close in the organisation's favour before restoring this ticket. Check the dispute in the Stripe dashboard.",
      );
    await changeTicketValidity(
      ctx,
      ticket,
      event,
      decision === "restore"
        ? undefined
        : { kind: "void", disputeId: ticket.restriction.disputeId },
      `${ticket.restriction.disputeId}:${decision}`,
    );

    return null;
  },
});

/**
 * Returns the Stripe dispute ID and whether a Ticket's suspension can currently be resolved
 * (won with no other blocking Payment disputes), or `null` if no dispute restriction applies.
 */
export const disputedTicket = memberQuery({
  permission: "participants:read",
  args: { ticketId: v.id("tickets") },
  returns: v.union(v.null(), v.object({ canDecide: v.boolean(), stripeDisputeId: v.string() })),
  handler: async (ctx, { ticketId }) => {
    const ticket = await ctx.db.get("tickets", ticketId);

    if (!ticket) return null;
    await requireEventWithMembership(ctx, ticket.eventId);

    if (!ticket.restriction) return null;
    const dispute = await ctx.db.get("paymentDisputes", ticket.restriction.disputeId);

    if (!dispute) return null;

    return {
      canDecide: ticket.restriction.kind === "suspended" && (await canDecideDispute(ctx, dispute)),
      stripeDisputeId: dispute.stripeDisputeId,
    };
  },
});

/**
 * Returns a paginated, sorted list of disputed Checkouts for an Event with Participant details,
 * Ticket restriction, current Payment dispute status, and resolution eligibility.
 */
export const listPage = memberQuery({
  permission: "participants:read",
  args: {
    eventId: v.id("events"),
    order: zodToConvex(sortOrderSchema),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, order, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);

    const checkouts = await paginateToExactEnd(
      (opts) =>
        paginator(ctx.db, schema)
          .query("checkoutSessions")
          .withIndex("by_event_and_disputed", (q) => q.eq("eventId", eventId).eq("disputed", true))
          .order(order)
          .paginate(opts),
      paginationOpts,
    );

    const page = await Promise.all(
      checkouts.page.map(async (checkout) => {
        const registrationId =
          checkout.detail.kind === "completed" ? checkout.detail.registrationId : null;

        const ticket = registrationId ? await ticketForRegistration(ctx, registrationId) : null;

        const restrictionDispute = ticket?.restriction
          ? await ctx.db.get("paymentDisputes", ticket.restriction.disputeId)
          : null;

        const displayDispute = (await currentDispute(ctx, checkout)) ?? restrictionDispute;

        const canDecide =
          ticket?.restriction?.kind === "suspended" &&
          (await canDecideDispute(ctx, restrictionDispute));

        return {
          checkoutId: checkout._id,
          registrationId,
          ticketId: ticket?._id ?? null,
          attendeeName: checkout.attendeeName,
          attendeeEmail: checkout.attendeeEmail,
          amountCents: checkout.amountCents,
          currency: CURRENCY_CODE,
          ticketRestriction: ticket?.restriction ? ticket.restriction.kind : null,
          disputeStatus: displayDispute?.status ?? null,
          stripeDisputeId: displayDispute?.stripeDisputeId ?? null,
          canDecide,
          updatedAt: displayDispute?.updatedAt ?? checkout.updatedAt,
        };
      }),
    );

    return { ...checkouts, page };
  },
});

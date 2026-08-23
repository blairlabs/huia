import { v } from "convex/values";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, query } from "./_generated/server";
import {
  consumeDiscountUseById,
  releaseDiscountUseById,
  reserveDiscountUse,
  resolveDiscount,
} from "./discountCodes";
import { MIN_CHARGE_CENTS } from "./lib/limits";
import { isAcceptingRegistrations } from "./lib/events";
import {
  confirmRegistration,
  type FieldValues,
  validateAndBuildFieldValues,
  validateAttendee,
} from "./lib/registrations";

const answerValue = v.union(v.string(), v.boolean(), v.null());

function checkoutFingerprint(input: {
  name: string;
  fieldValues: FieldValues;
  discountCodeId?: Id<"discountCodes"> | null;
}): string {
  return JSON.stringify({
    name: input.name,
    fieldValues: input.fieldValues,
    discountCodeId: input.discountCodeId ?? null,
  });
}

function isReusableCheckout(
  checkout: Doc<"checkoutSessions">,
  amountCents: number,
  fingerprint: string,
): boolean {
  return (
    checkout.expiresAt > Date.now() &&
    checkout.amountCents === amountCents &&
    checkoutFingerprint({
      name: checkout.attendeeName,
      fieldValues: checkout.fieldValues,
      discountCodeId: checkout.discountCodeId,
    }) === fingerprint
  );
}
const CHECKOUT_TTL_MS = 35 * 60 * 1000;
const SWEEP_BATCH = 100;

export const prepare = internalMutation({
  args: {
    orgSlug: v.string(),
    eventSlug: v.string(),
    attendeeName: v.string(),
    attendeeEmail: v.string(),
    answers: v.record(v.string(), answerValue),
    discountCode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const org = await ctx.db
      .query("organizations")
      .withIndex("by_slug", (q) => q.eq("slug", args.orgSlug))
      .unique();
    if (!org) throw new ConvexError("Event not found");
    const event = await ctx.db
      .query("events")
      .withIndex("by_org_and_slug", (q) => q.eq("orgId", org._id).eq("slug", args.eventSlug))
      .unique();
    if (!event) throw new ConvexError("Event not found");
    if (!isAcceptingRegistrations(event.status)) {
      throw new ConvexError("Registration is closed for this event");
    }
    if (event.ticketPriceCents <= 0) {
      throw new ConvexError("This event does not require payment");
    }

    const { name, email } = validateAttendee(args.attendeeName, args.attendeeEmail);
    const fieldValues = await validateAndBuildFieldValues(ctx, event, args.answers);

    let discountCodeId: Id<"discountCodes"> | undefined;
    let resolvedCode: Doc<"discountCodes"> | undefined;
    let amountCents = event.ticketPriceCents;

    if (args.discountCode?.trim()) {
      // Validate the code, compute the price, and reserve a use now. The hold
      // is released if the checkout expires or is cancelled before payment.
      const resolved = await resolveDiscount(ctx, event, args.discountCode);
      amountCents = resolved.finalAmountCents;
      discountCodeId = resolved.codeDoc._id;
      resolvedCode = resolved.codeDoc;
    }

    // A discount that drops the price below Stripe's chargeable minimum becomes
    // a free registration rather than an unchargeable (and rejected) checkout.
    if (amountCents > 0 && amountCents < MIN_CHARGE_CENTS) amountCents = 0;

    // Resolve the price (incl. free/100%-off codes) before requiring payments:
    // a fully-discounted registration needs no Stripe account.
    if (amountCents === 0) {
      const { accessToken } = await confirmRegistration(ctx, {
        event,
        name,
        email,
        fieldValues,
      });
      if (resolvedCode) await reserveDiscountUse(ctx, resolvedCode);
      return { kind: "free" as const, accessToken };
    }

    if (!org.stripePaymentsEnabled || !org.stripeAccountId) {
      throw new ConvexError("This organiser can't accept payments yet");
    }

    // Reuse an in-flight checkout for the same submission instead of creating a
    // duplicate (and a second Stripe session) on double-submit or retry. The
    // checkout id is also the Stripe idempotency key, so reusing it makes
    // session creation truly idempotent. Match the full registration snapshot,
    // not just the amount, so changing any answer (which can leave the price
    // unchanged) starts a fresh checkout rather than resurfacing a stale one.
    const fingerprint = checkoutFingerprint({ name, fieldValues, discountCodeId });
    const reusable = (
      await ctx.db
        .query("checkoutSessions")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", event._id).eq("attendeeEmail", email),
        )
        .filter((q) => q.eq(q.field("status"), "pending"))
        .collect()
    ).find((c) => isReusableCheckout(c, amountCents, fingerprint));
    if (reusable) {
      return {
        kind: "paid" as const,
        checkoutId: reusable._id,
        amountCents: reusable.amountCents,
        stripeAccountId: reusable.stripeAccountId,
        attendeeEmail: email,
        eventName: event.name,
        orgSlug: org.slug,
        eventSlug: event.slug,
      };
    }

    const now = Date.now();
    if (resolvedCode) await reserveDiscountUse(ctx, resolvedCode);
    const checkoutId = await ctx.db.insert("checkoutSessions", {
      eventId: event._id,
      attendeeName: name,
      attendeeEmail: email,
      fieldValues,
      discountCodeId,
      discountUseReserved: resolvedCode !== undefined,
      amountCents,
      status: "pending",
      stripeAccountId: org.stripeAccountId,
      expiresAt: now + CHECKOUT_TTL_MS,
      updatedAt: now,
    });

    return {
      kind: "paid" as const,
      checkoutId,
      amountCents,
      stripeAccountId: org.stripeAccountId,
      attendeeEmail: email,
      eventName: event.name,
      orgSlug: org.slug,
      eventSlug: event.slug,
    };
  },
});

export const attachSession = internalMutation({
  args: {
    checkoutId: v.id("checkoutSessions"),
    stripeSessionId: v.string(),
  },
  handler: async (ctx, { checkoutId, stripeSessionId }) => {
    await ctx.db.patch(checkoutId, {
      stripeSessionId,
      updatedAt: Date.now(),
    });
  },
});

export const complete = internalMutation({
  args: { stripeSessionId: v.string() },
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
      .unique();
    if (!checkout) return null;
    if (checkout.status === "completed") {
      if (!checkout.registrationId) return null;
      const ticket = await ctx.db
        .query("tickets")
        .withIndex("by_registration", (q) => q.eq("registrationId", checkout.registrationId!))
        .unique();
      return ticket ? { accessToken: ticket.accessToken } : null;
    }

    // The payment succeeded, so honour it even if the session was already swept
    // to "expired" by the cron/timeout race — the customer has been charged.
    const event = await ctx.db.get(checkout.eventId);
    if (!event) {
      // Nothing left to register against; don't throw, or the webhook would
      // return non-200 and Stripe would retry the same payload forever.
      console.error("Checkout completed for a missing event", checkout._id);
      return null;
    }

    // Field values were validated and snapshotted at checkout creation time, so
    // completion never re-validates against (possibly changed) live fields — a
    // post-payment validation error here would strand a paid customer.
    const { accessToken, registrationId } = await confirmRegistration(ctx, {
      event,
      name: checkout.attendeeName,
      email: checkout.attendeeEmail,
      fieldValues: checkout.fieldValues,
    });

    // The discount use was reserved at checkout creation. If the hold is still
    // held it stands in as the consumption; if it was already released by an
    // expiry/sweep race, re-count it now that payment succeeded — without
    // re-enforcing maxUses, which could reject and strand the paid customer.
    if (checkout.discountCodeId && !checkout.discountUseReserved) {
      await consumeDiscountUseById(ctx, checkout.discountCodeId);
    }

    await ctx.db.patch(checkout._id, {
      status: "completed",
      registrationId,
      updatedAt: Date.now(),
    });

    return { accessToken };
  },
});

export const release = internalMutation({
  args: {
    checkoutId: v.optional(v.id("checkoutSessions")),
    stripeSessionId: v.optional(v.string()),
    reason: v.string(),
  },
  handler: async (ctx, { checkoutId, stripeSessionId }) => {
    const checkout = checkoutId
      ? await ctx.db.get(checkoutId)
      : stripeSessionId
        ? await ctx.db
            .query("checkoutSessions")
            .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
            .unique()
        : null;
    if (!checkout || checkout.status !== "pending") return;

    if (checkout.discountUseReserved && checkout.discountCodeId) {
      await releaseDiscountUseById(ctx, checkout.discountCodeId);
    }

    await ctx.db.patch(checkout._id, {
      status: "expired",
      updatedAt: Date.now(),
      discountUseReserved: false,
    });
  },
});

export const sweepExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const expired = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_status_and_expiry", (q) => q.eq("status", "pending").lt("expiresAt", now))
      .take(SWEEP_BATCH);

    for (const checkout of expired) {
      if (checkout.discountUseReserved && checkout.discountCodeId) {
        await releaseDiscountUseById(ctx, checkout.discountCodeId);
      }
      await ctx.db.patch(checkout._id, {
        status: "expired",
        updatedAt: now,
        discountUseReserved: false,
      });
    }

    if (expired.length === SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.checkouts.sweepExpired, {});
    }
  },
});

export const statusBySession = query({
  args: { stripeSessionId: v.string() },
  handler: async (ctx, { stripeSessionId }) => {
    const checkout = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_stripe_session", (q) => q.eq("stripeSessionId", stripeSessionId))
      .unique();
    if (!checkout) return { status: "not_found" as const };

    if (checkout.status === "completed" && checkout.registrationId) {
      const ticket = await ctx.db
        .query("tickets")
        .withIndex("by_registration", (q) => q.eq("registrationId", checkout.registrationId!))
        .unique();
      return {
        status: "completed" as const,
        accessToken: ticket?.accessToken,
      };
    }

    return { status: checkout.status };
  },
});

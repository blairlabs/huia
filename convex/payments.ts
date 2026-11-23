import { ConvexError, v } from "convex/values";
import { paginationOptsValidator, type PaginationOptions } from "convex/server";
import { paginator } from "convex-helpers/server/pagination";
import { zodToConvex } from "convex-helpers/server/zod4";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env, type QueryCtx } from "@/convex/_generated/server";
import schema from "@/convex/schema";
import { stripePaymentDashboardUrl } from "@/convex/checkouts/stripeDashboard";
import { requireEventWithMembership } from "@/convex/lib/events";
import { memberQuery } from "@/convex/lib/functions";
import {
  assertTablePageSize,
  emptyPage,
  paginateToExactEnd,
  searchableTerm,
} from "@/convex/lib/tablePages";
import { REVENUE_CHECKOUT_READ_LIMIT } from "@/shared/limits";
import { paymentFilterSchema, paymentState, type PaymentFilter } from "@/shared/payments";
import { sortOrderSchema } from "@/shared/table-page";

const PAYMENT_EXPORT_LIMIT = 500;

type SortOrder = "asc" | "desc";

async function latestDispute(ctx: QueryCtx, checkoutId: Id<"checkoutSessions">) {
  return await ctx.db
    .query("paymentDisputes")
    .withIndex("by_checkout_and_status", (q) => q.eq("checkoutId", checkoutId))
    .order("desc")
    .first();
}

async function paymentRow(ctx: QueryCtx, checkout: Doc<"checkoutSessions">) {
  const dispute = await latestDispute(ctx, checkout._id);
  const { detail } = checkout;

  return {
    _id: checkout._id,
    _creationTime: checkout._creationTime,
    attendeeName: checkout.attendeeName,
    attendeeEmail: checkout.attendeeEmail,
    amountCents: checkout.amountCents,
    discount: checkout.discount
      ? { code: checkout.discount.code, amountCents: checkout.discount.amountCents }
      : null,
    state: paymentState({
      status: checkout.status,
      refundedAt: detail.kind === "refunded" ? detail.refundedAt : undefined,
      refundFailedAt: checkout.refundFailedAt,
    }),
    disputeStatus: dispute?.status ?? null,
    completedAt: detail.kind === "completed" ? detail.completedAt : null,
    stripePaymentIntentId: checkout.stripePaymentIntentId ?? null,
    stripeUrl: checkout.stripePaymentIntentId
      ? stripePaymentDashboardUrl(checkout.stripePaymentIntentId, env.STRIPE_SECRET_KEY)
      : null,
  };
}

type PaymentRow = Awaited<ReturnType<typeof paymentRow>>;

async function paymentRows(ctx: QueryCtx, checkouts: Doc<"checkoutSessions">[]) {
  return await Promise.all(checkouts.map((checkout) => paymentRow(ctx, checkout)));
}

async function disputedCheckouts(ctx: QueryCtx, disputes: Doc<"paymentDisputes">[]) {
  const checkoutIds = [
    ...new Set(disputes.flatMap((dispute) => (dispute.checkoutId ? [dispute.checkoutId] : []))),
  ];

  const checkouts = await Promise.all(
    checkoutIds.map((checkoutId) => ctx.db.get("checkoutSessions", checkoutId)),
  );

  return checkouts.filter((checkout) => checkout !== null);
}

function checkoutsForFilter(
  ctx: QueryCtx,
  eventId: Id<"events">,
  filter: Exclude<PaymentFilter, "disputed"> | undefined,
) {
  const checkouts = paginator(ctx.db, schema).query("checkoutSessions");

  switch (filter) {
    case undefined:
      return checkouts.withIndex("by_event", (q) => q.eq("eventId", eventId));
    case "refund-failed":
      return checkouts.withIndex("by_event_and_refund_failed_at", (q) =>
        q.eq("eventId", eventId).gt("refundFailedAt", 0),
      );
    case "pending":
    case "completed":
    case "expired":
    case "refunded":
      return checkouts.withIndex("by_event_and_status", (q) =>
        q.eq("eventId", eventId).eq("status", filter),
      );
  }
}

async function paymentsPage(
  ctx: QueryCtx,
  eventId: Id<"events">,
  filter: PaymentFilter | undefined,
  order: SortOrder,
  paginationOpts: PaginationOptions,
) {
  if (filter === "disputed") {
    const disputes = await paginateToExactEnd(
      (opts) =>
        paginator(ctx.db, schema)
          .query("paymentDisputes")
          .withIndex("by_event", (q) => q.eq("eventId", eventId))
          .order(order)
          .paginate(opts),
      paginationOpts,
    );

    return {
      ...disputes,
      page: await paymentRows(ctx, await disputedCheckouts(ctx, disputes.page)),
    };
  }

  const checkouts = await paginateToExactEnd(
    (opts) => checkoutsForFilter(ctx, eventId, filter).order(order).paginate(opts),
    paginationOpts,
  );

  return { ...checkouts, page: await paymentRows(ctx, checkouts.page) };
}

const paymentFilter = v.optional(zodToConvex(paymentFilterSchema));

export const listPage = memberQuery({
  permission: "payments:read",
  args: {
    eventId: v.id("events"),
    filter: paymentFilter,
    order: zodToConvex(sortOrderSchema),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, filter, order, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);

    return await paymentsPage(ctx, eventId, filter, order, paginationOpts);
  },
});

export const searchPage = memberQuery({
  permission: "payments:read",
  args: { eventId: v.id("events"), term: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { eventId, term, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);
    const search = searchableTerm(term);

    if (!search) return emptyPage<PaymentRow>();

    const checkouts = await ctx.db
      .query("checkoutSessions")
      .withSearchIndex("search_text", (q) => q.search("searchText", search).eq("eventId", eventId))
      .paginate(paginationOpts);

    return { ...checkouts, page: await paymentRows(ctx, checkouts.page) };
  },
});

export const exportPage = memberQuery({
  permission: "payments:read",
  args: { eventId: v.id("events"), filter: paymentFilter, paginationOpts: paginationOptsValidator },
  handler: async (ctx, { eventId, filter, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);

    if (paginationOpts.numItems > PAYMENT_EXPORT_LIMIT) {
      throw new ConvexError(`Cannot export more than ${PAYMENT_EXPORT_LIMIT} payments at once`);
    }

    return await paymentsPage(ctx, eventId, filter, "asc", paginationOpts);
  },
});

export const exportByIds = memberQuery({
  permission: "payments:read",
  args: { eventId: v.id("events"), checkoutIds: v.array(v.id("checkoutSessions")) },
  handler: async (ctx, { eventId, checkoutIds }) => {
    await requireEventWithMembership(ctx, eventId);

    if (checkoutIds.length > PAYMENT_EXPORT_LIMIT) {
      throw new ConvexError(`Cannot export more than ${PAYMENT_EXPORT_LIMIT} payments at once`);
    }

    const checkouts = await Promise.all(
      checkoutIds.map((checkoutId) => ctx.db.get("checkoutSessions", checkoutId)),
    );

    if (checkouts.some((checkout) => checkout !== null && checkout.eventId !== eventId)) {
      throw new ConvexError("Payments must belong to the same event");
    }

    return await paymentRows(
      ctx,
      checkouts.filter((checkout) => checkout !== null),
    );
  },
});

export const revenueForEvent = memberQuery({
  permission: "payments:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    await requireEventWithMembership(ctx, eventId);

    const completed = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "completed"))
      .take(REVENUE_CHECKOUT_READ_LIMIT + 1);

    const counted = completed.slice(0, REVENUE_CHECKOUT_READ_LIMIT);

    return {
      paidCents: counted.reduce((sum, checkout) => sum + checkout.amountCents, 0),
      discountCents: counted.reduce(
        (sum, checkout) => sum + (checkout.discount?.amountCents ?? 0),
        0,
      ),
      capped: completed.length > REVENUE_CHECKOUT_READ_LIMIT,
    };
  },
});

import { memberQuery } from "@/convex/lib/functions";
import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { PaginationOptions } from "convex/server";
import { paginator } from "convex-helpers/server/pagination";
import { zodToConvex } from "convex-helpers/server/zod4";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { env } from "@/convex/_generated/server";
import type { QueryCtx } from "@/convex/_generated/server";
import schema from "@/convex/schema";
import { stripePaymentDashboardUrl } from "@/convex/checkouts/stripeDashboard";
import { requireEventWithMembership } from "@/convex/lib/events";
import {
  assertTablePageSize,
  emptyPage,
  paginateToExactEnd,
  searchableTerm,
} from "@/convex/lib/tablePages";
import { REVENUE_CHECKOUT_READ_LIMIT } from "@/shared/limits";
import type { DisputeStatus } from "@/shared/payment-disputes";
import { paymentFilterSchema, paymentState } from "@/shared/payments";
import type { PaymentFilter, RefundOutcome } from "@/shared/payments";
import { sortOrderSchema } from "@/shared/table-page";
import { casesHandled } from "@/shared/defects";

const PAYMENT_EXPORT_LIMIT = 500;

const REVENUE_READ_BYTES = 8 * 1024 * 1024;

type SortOrder = "asc" | "desc";

const OPEN_DISPUTE_STATUSES = [
  "needs_response",
  "under_review",
  "appeal_needs_response",
  "appeal_under_review",
] as const satisfies readonly DisputeStatus[];

const DISPUTE_STATUS_PRIORITY = [OPEN_DISPUTE_STATUSES, ["lost"], ["won"]] as const;

async function latestDisputeWithStatus(
  ctx: QueryCtx,
  checkoutId: Id<"checkoutSessions">,
  status: DisputeStatus,
) {
  return await ctx.db
    .query("paymentDisputes")
    .withIndex("by_checkout_and_status_and_updated_at", (q) =>
      q.eq("checkoutId", checkoutId).eq("status", status),
    )
    .order("desc")
    .first();
}

/** Returns the most relevant Payment dispute for a Checkout, preferring open disputes over lost and then won disputes, or `null` if undisputed. */
export async function currentDispute(ctx: QueryCtx, checkout: Doc<"checkoutSessions">) {
  if (!checkout.disputed) return null;

  for (const statuses of DISPUTE_STATUS_PRIORITY) {
    const disputes = await Promise.all(
      statuses.map((status) => latestDisputeWithStatus(ctx, checkout._id, status)),
    );

    const latest = disputes
      .filter((dispute) => dispute !== null)
      .reduce<Doc<"paymentDisputes"> | null>(
        (best, dispute) => (!best || dispute.updatedAt > best.updatedAt ? dispute : best),
        null,
      );

    if (latest) return latest;
  }

  return null;
}

function checkoutPaymentState(checkout: Doc<"checkoutSessions">) {
  return paymentState(
    checkout.detail.kind === "refunded"
      ? { status: "refunded", refund: checkout.detail.refund.kind }
      : { status: checkout.detail.kind },
  );
}

/** Formats a Checkout document into a Payments table row with Discount Code details, payment state, current Payment dispute status, and Stripe dashboard URL. */
export async function paymentRow(ctx: QueryCtx, checkout: Doc<"checkoutSessions">) {
  const dispute = await currentDispute(ctx, checkout);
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
    state: checkoutPaymentState(checkout),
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

const REFUND_OUTCOME_FOR_FILTER = {
  refunding: "pending",
  refunded: "succeeded",
  "refund-failed": "failed",
} as const satisfies Record<"refunding" | "refunded" | "refund-failed", RefundOutcome>;

function checkoutsForFilter(
  ctx: QueryCtx,
  eventId: Id<"events">,
  filter: PaymentFilter | undefined,
  order: SortOrder,
) {
  const checkouts = paginator(ctx.db, schema).query("checkoutSessions");

  switch (filter) {
    case undefined:
      return checkouts.withIndex("by_event", (q) => q.eq("eventId", eventId)).order(order);
    case "disputed":
      return checkouts
        .withIndex("by_event_and_disputed", (q) => q.eq("eventId", eventId).eq("disputed", true))
        .order(order);
    case "refunding":
    case "refunded":
    case "refund-failed":
      return checkouts
        .withIndex("by_event_and_status_and_refund", (q) =>
          q
            .eq("eventId", eventId)
            .eq("status", "refunded")
            .eq("detail.refund.kind", REFUND_OUTCOME_FOR_FILTER[filter]),
        )
        .order(order);
    case "pending":
    case "completed":
    case "expired":
      return checkouts
        .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", filter))
        .order(order);
    default:
      return casesHandled(filter);
  }
}

async function paymentsPage(
  ctx: QueryCtx,
  eventId: Id<"events">,
  filter: PaymentFilter | undefined,
  order: SortOrder,
  paginationOpts: PaginationOptions,
) {
  const checkouts = await paginateToExactEnd(
    (opts) => checkoutsForFilter(ctx, eventId, filter, order).paginate(opts),
    paginationOpts,
  );

  return { ...checkouts, page: await paymentRows(ctx, checkouts.page) };
}

const paymentFilter = v.optional(zodToConvex(paymentFilterSchema));

/** Returns an exact-end paginated page of Payment rows for an Event, filtered by payment or dispute state and sorted by creation order. */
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

/** Searches an Event's Checkouts by Participant name, email, or search text and returns a paginated page of Payment rows, or an empty page for blank queries. */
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

/** Exports a paginated page of Payment rows for an Event in ascending creation order, capped at the export page limit. */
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

/** Exports Payment rows for a bounded list of Checkout IDs belonging to the given Event, skipping missing records. */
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

/** Sums `amountCents` across completed Checkouts for an Event and reports `capped: true` when the read exceeds the revenue query limit. */
export const revenueForEvent = memberQuery({
  permission: "payments:read",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    await requireEventWithMembership(ctx, eventId);

    const completed = await ctx.db
      .query("checkoutSessions")
      .withIndex("by_event_and_status", (q) => q.eq("eventId", eventId).eq("status", "completed"))
      .paginate({
        numItems: REVENUE_CHECKOUT_READ_LIMIT,
        cursor: null,
        maximumBytesRead: REVENUE_READ_BYTES,
      });

    return {
      paidCents: completed.page.reduce((sum, checkout) => sum + checkout.amountCents, 0),
      capped: !completed.isDone,
    };
  },
});

import { ConvexError, v } from "convex/values";
import {
  paginationOptsValidator,
  type PaginationOptions,
  type PaginationResult,
} from "convex/server";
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
import type { DisputeStatus } from "@/shared/payment-disputes";
import { paymentFilterSchema, paymentState, type PaymentFilter } from "@/shared/payments";
import { sortOrderSchema } from "@/shared/table-page";

const PAYMENT_EXPORT_LIMIT = 500;

const REVENUE_READ_BYTES = 8 * 1024 * 1024;

type SortOrder = "asc" | "desc";

const DISPUTES_PER_CHECKOUT_READ_LIMIT = 20;

const RESOLVED_DISPUTE_STATUSES = new Set<DisputeStatus>(["won", "lost"]);

async function currentDispute(ctx: QueryCtx, checkout: Doc<"checkoutSessions">) {
  if (!checkout.disputed) return null;

  const disputes = await ctx.db
    .query("paymentDisputes")
    .withIndex("by_checkout_and_status", (q) => q.eq("checkoutId", checkout._id))
    .take(DISPUTES_PER_CHECKOUT_READ_LIMIT);

  const open = disputes.filter((dispute) => !RESOLVED_DISPUTE_STATUSES.has(dispute.status));
  const candidates = open.length > 0 ? open : disputes;

  return candidates.reduce<Doc<"paymentDisputes"> | null>(
    (latest, dispute) => (!latest || dispute.updatedAt > latest.updatedAt ? dispute : latest),
    null,
  );
}

function checkoutPaymentState(checkout: Doc<"checkoutSessions">) {
  return paymentState({
    status: checkout.status,
    refundedAt: checkout.detail.kind === "refunded" ? checkout.detail.refundedAt : undefined,
    refundFailedAt: checkout.refundFailedAt,
  });
}

async function paymentRow(ctx: QueryCtx, checkout: Doc<"checkoutSessions">) {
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

const REFUND_STATES = new Set<PaymentFilter>(["refunding", "refunded", "refund-failed"]);

function checkoutsForFilter(
  ctx: QueryCtx,
  eventId: Id<"events">,
  filter: PaymentFilter | undefined,
) {
  const checkouts = paginator(ctx.db, schema).query("checkoutSessions");

  switch (filter) {
    case undefined:
      return checkouts.withIndex("by_event", (q) => q.eq("eventId", eventId));
    case "disputed":
      return checkouts.withIndex("by_event_and_disputed", (q) =>
        q.eq("eventId", eventId).eq("disputed", true),
      );
    case "refunding":
    case "refunded":
    case "refund-failed":
      return checkouts.withIndex("by_event_and_status", (q) =>
        q.eq("eventId", eventId).eq("status", "refunded"),
      );
    case "pending":
    case "completed":
    case "expired":
      return checkouts.withIndex("by_event_and_status", (q) =>
        q.eq("eventId", eventId).eq("status", filter),
      );
  }
}

async function paginateMatching(
  paginate: (opts: PaginationOptions) => Promise<PaginationResult<Doc<"checkoutSessions">>>,
  matches: (checkout: Doc<"checkoutSessions">) => boolean,
  paginationOpts: PaginationOptions,
): Promise<PaginationResult<Doc<"checkoutSessions">>> {
  const page: Doc<"checkoutSessions">[] = [];
  let cursor = paginationOpts.cursor;

  for (;;) {
    const result = await paginate({
      ...paginationOpts,
      numItems: paginationOpts.numItems - page.length,
      cursor,
    });

    page.push(...result.page.filter(matches));

    if (result.isDone || page.length >= paginationOpts.numItems) return { ...result, page };

    cursor = result.continueCursor;
  }
}

async function paymentsPage(
  ctx: QueryCtx,
  eventId: Id<"events">,
  filter: PaymentFilter | undefined,
  order: SortOrder,
  paginationOpts: PaginationOptions,
) {
  const matches = (checkout: Doc<"checkoutSessions">) =>
    !filter || !REFUND_STATES.has(filter) || checkoutPaymentState(checkout) === filter;

  const checkouts = await paginateToExactEnd(
    (opts) =>
      paginateMatching(
        (pageOpts) => checkoutsForFilter(ctx, eventId, filter).order(order).paginate(pageOpts),
        matches,
        opts,
      ),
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

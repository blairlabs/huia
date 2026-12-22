import { paginationOptsValidator } from "convex/server";
import { v, ConvexError } from "convex/values";
import { paginator } from "convex-helpers/server/pagination";
import { zodToConvex } from "convex-helpers/server/zod4";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import { requireEventEditable, requireEventWithMembership } from "@/convex/lib/events";
import { bulkMemberMutation, memberMutation, memberQuery } from "@/convex/lib/functions";
import { memberSchemaMutation } from "@/convex/lib/schemaMutations";
import { assertTablePageSize, paginateToExactEnd } from "@/convex/lib/tablePages";
import schema from "@/convex/schema";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { sortOrderSchema } from "@/shared/table-page";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import {
  discountValueError,
  isDiscountCodeExhausted,
  isDiscountCodeRedeemable,
  validityWindowError,
} from "@/shared/discount-codes";
import { createDiscountCodeArgs, updateDiscountCodeArgs } from "@/shared/discount-code-args";
import { validationError } from "@/convex/lib/zodMutations";
import { casesHandled } from "@/shared/defects";

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function computeFinalAmountCents(
  ticketPriceCents: number,
  type: Doc<"discountCodes">["type"],
  value: number,
): number {
  switch (type) {
    case "percent":
      return Math.round((ticketPriceCents * (100 - value)) / 100);
    case "amount":
      return Math.max(0, ticketPriceCents - value);
    case "free":
      return 0;
    default:
      return casesHandled(type);
  }
}

function assertDiscountValue(
  type: Doc<"discountCodes">["type"],
  value: number,
  ticketPriceCents: number,
): void {
  const message = discountValueError(type, value, ticketPriceCents);

  if (message) throw validationError(["value"], message);
}

function assertValidityWindow(validFrom?: number, validUntil?: number): void {
  const issue = validityWindowError(validFrom, validUntil);

  if (issue) throw validationError([issue.path], issue.message);
}

/** Looks up a Discount Code on an Event after trimming and uppercasing `codeString`, or returns `null` if absent. */
export async function findDiscountCode(
  ctx: MutationCtx,
  eventId: Id<"events">,
  codeString: string,
): Promise<Doc<"discountCodes"> | null> {
  return await ctx.db
    .query("discountCodes")
    .withIndex("by_event_and_code", (q) =>
      q.eq("eventId", eventId).eq("code", normalizeCode(codeString)),
    )
    .unique();
}

/** Resolves a redeemable Discount Code and computed final ticket price in cents for an Event, crediting matching `releasableHolds` or returning `null` if unusable. */
export async function resolveDiscount(
  ctx: MutationCtx,
  event: Doc<"events">,
  codeString: string,
  releasableHolds: readonly Id<"discountCodes">[] = [],
): Promise<{ codeDoc: Doc<"discountCodes">; finalAmountCents: number } | null> {
  const codeDoc = await findDiscountCode(ctx, event._id, codeString);

  if (!codeDoc) return null;

  const ownHolds = releasableHolds.filter((id) => id === codeDoc._id).length;

  if (!isDiscountCodeRedeemable(codeDoc, Date.now(), ownHolds)) return null;

  return {
    codeDoc,
    finalAmountCents: computeFinalAmountCents(event.ticketPriceCents, codeDoc.type, codeDoc.value),
  };
}

/** Outcome of reserving one Discount Code use: `missing` when the code was deleted, `exhausted` when it reached `maxUses`. */
export type DiscountUseReservation =
  | { kind: "reserved" }
  | { kind: "missing" }
  | { kind: "exhausted" };

/** Increments `usedCount` for a Discount Code and triggers a depletion Notification once `maxUses` is reached, or returns `missing` or `exhausted` without writing. */
export async function reserveDiscountUse(
  ctx: MutationCtx,
  codeDoc: Doc<"discountCodes">,
): Promise<DiscountUseReservation> {
  const fresh = await ctx.db.get("discountCodes", codeDoc._id);

  if (!fresh) return { kind: "missing" };

  if (isDiscountCodeExhausted(fresh)) return { kind: "exhausted" };

  await ctx.db.patch("discountCodes", fresh._id, {
    usedCount: fresh.usedCount + 1,
    updatedAt: Date.now(),
  });

  if (fresh.maxUses !== undefined && fresh.usedCount + 1 >= fresh.maxUses) {
    await notifyDiscountDepleted(ctx, fresh._id);
  }

  return { kind: "reserved" };
}

/** Returns whether the Discount Code exists and has reached its `maxUses` cap; returns `false` if deleted. */
export async function isDiscountCodeExhaustedById(
  ctx: QueryCtx,
  discountCodeId: Id<"discountCodes">,
): Promise<boolean> {
  const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

  return codeDoc !== null && isDiscountCodeExhausted(codeDoc);
}

/** Loads a Discount Code by ID and reserves one use via `reserveDiscountUse`, returning `missing` when it was deleted. */
export async function reserveDiscountUseById(
  ctx: MutationCtx,
  discountCodeId: Id<"discountCodes">,
): Promise<DiscountUseReservation> {
  const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

  if (!codeDoc) return { kind: "missing" };

  return await reserveDiscountUse(ctx, codeDoc);
}

/** Decrements `usedCount` by one for a Discount Code when its document exists and `usedCount` is positive. */
export async function releaseDiscountUseById(
  ctx: MutationCtx,
  discountCodeId: Id<"discountCodes">,
): Promise<void> {
  const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

  if (!codeDoc || codeDoc.usedCount <= 0) return;
  await ctx.db.patch("discountCodes", codeDoc._id, {
    usedCount: codeDoc.usedCount - 1,
    updatedAt: Date.now(),
  });
}

/** Lists Discount Codes for an Event in descending creation order, capped at the shared list read limit. */
export const listForEvent = memberQuery({
  permission: "discounts:manage",
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    await requireEventWithMembership(ctx, eventId);

    return toCappedList(
      await ctx.db
        .query("discountCodes")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .order("desc")
        .take(CAPPED_LIST_READ_LIMIT),
    );
  },
});

/** Paginates Discount Codes for an Event in the requested sort order. */
export const listPage = memberQuery({
  permission: "discounts:manage",
  args: {
    eventId: v.id("events"),
    order: zodToConvex(sortOrderSchema),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, order, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);

    return await paginateToExactEnd(
      (opts) =>
        paginator(ctx.db, schema)
          .query("discountCodes")
          .withIndex("by_event", (q) => q.eq("eventId", eventId))
          .order(order)
          .paginate(opts),
      paginationOpts,
    );
  },
});

/** Creates a Discount Code for an editable Event after validating its value, validity window, and per-Event code uniqueness. */
export const create = memberSchemaMutation({
  permission: "discounts:manage",
  audit: { action: "Created discount code", table: "discountCodes" },
  args: createDiscountCodeArgs,
  handler: async (ctx, args) => {
    const event = await requireEventEditable(ctx, args.eventId);

    assertDiscountValue(args.type, args.value, event.ticketPriceCents);
    assertValidityWindow(args.validFrom, args.validUntil);

    const existing = await ctx.db
      .query("discountCodes")
      .withIndex("by_event_and_code", (q) => q.eq("eventId", args.eventId).eq("code", args.code))
      .unique();

    if (existing) throw new ConvexError("A discount code with this name already exists");

    return await ctx.db.insert("discountCodes", {
      eventId: args.eventId,
      code: args.code,
      type: args.type,
      value: args.value,
      maxUses: args.maxUses,
      validFrom: args.validFrom,
      validUntil: args.validUntil,
      usedCount: 0,
      active: args.active,
      updatedAt: Date.now(),
    });
  },
});

/** Updates a Discount Code on an editable Event, validates value, window, and code uniqueness, and schedules an update Notification. */
export const update = memberSchemaMutation({
  permission: "discounts:manage",
  audit: { action: "Edited discount code", table: "discountCodes" },
  args: updateDiscountCodeArgs,
  handler: async (ctx, { discountCodeId, maxUses, validFrom, validUntil, ...rest }) => {
    const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

    if (!codeDoc) throw new ConvexError("Discount code not found");
    const event = await requireEventEditable(ctx, codeDoc.eventId);

    const nextType = rest.type ?? codeDoc.type;
    const nextValue = nextType === "free" ? (rest.value ?? 0) : (rest.value ?? codeDoc.value);
    const nextValidFrom = validFrom === undefined ? codeDoc.validFrom : (validFrom ?? undefined);

    const nextValidUntil =
      validUntil === undefined ? codeDoc.validUntil : (validUntil ?? undefined);

    assertDiscountValue(nextType, nextValue, event.ticketPriceCents);
    assertValidityWindow(nextValidFrom, nextValidUntil);

    const patch: Partial<Doc<"discountCodes">> = { updatedAt: Date.now() };

    const { code } = rest;

    if (code !== undefined) {
      const existing = await ctx.db
        .query("discountCodes")
        .withIndex("by_event_and_code", (q) => q.eq("eventId", codeDoc.eventId).eq("code", code))
        .unique();

      if (existing && existing._id !== discountCodeId) {
        throw new ConvexError("A discount code with this name already exists");
      }

      patch.code = code;
    }

    if (rest.type !== undefined) patch.type = rest.type;

    if (rest.value !== undefined) patch.value = rest.value;

    if (nextType === "free" && rest.value === undefined) patch.value = 0;

    if (rest.active !== undefined) patch.active = rest.active;

    if (maxUses !== undefined) patch.maxUses = maxUses ?? undefined;

    if (validFrom !== undefined) patch.validFrom = validFrom ?? undefined;

    if (validUntil !== undefined) patch.validUntil = validUntil ?? undefined;

    await ctx.db.patch("discountCodes", discountCodeId, patch);

    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "discount_code.updated",
      event,
      discount: { code: patch.code ?? codeDoc.code, maxUses: patch.maxUses ?? codeDoc.maxUses },
      count: 1,
      url: eventDashboardUrl(event._id, "settings", "?tab=pricing"),
    });
  },
});

/** Deletes a Discount Code from an editable Event. */
export const remove = memberMutation({
  permission: "discounts:manage",
  audit: { action: "Removed discount code", table: "discountCodes" },
  args: { discountCodeId: v.id("discountCodes") },
  handler: async (ctx, { discountCodeId }) => {
    const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

    if (!codeDoc) throw new ConvexError("Discount code not found");
    await requireEventEditable(ctx, codeDoc.eventId);
    await ctx.db.delete("discountCodes", discountCodeId);
  },
});

const BULK_MUTATION_LIMIT = 100;

async function requireEditableDiscountCodes(
  ctx: MutationCtx & Pick<MemberContext, "org" | "can">,
  discountCodeIds: Id<"discountCodes">[],
): Promise<Doc<"discountCodes">[]> {
  if (discountCodeIds.length > BULK_MUTATION_LIMIT) {
    throw new ConvexError(`Cannot update more than ${BULK_MUTATION_LIMIT} discount codes at once`);
  }

  const codes = (
    await Promise.all(
      [...new Set(discountCodeIds)].map((discountCodeId) =>
        ctx.db.get("discountCodes", discountCodeId),
      ),
    )
  ).filter((codeDoc) => codeDoc !== null);

  if (codes.length === 0) return [];

  const eventId = codes[0].eventId;
  await requireEventEditable(ctx, eventId);

  if (codes.some((codeDoc) => codeDoc.eventId !== eventId)) {
    throw new ConvexError("Discount codes must belong to the same event");
  }

  return codes;
}

/** Deletes up to 100 Discount Codes belonging to the same editable Event. */
export const removeMany = bulkMemberMutation({
  permission: "discounts:manage",
  audit: { action: "Removed discount codes", table: "discountCodes" },
  args: { discountCodeIds: v.array(v.id("discountCodes")) },
  handler: async (ctx, { discountCodeIds }) => {
    const codes = await requireEditableDiscountCodes(ctx, discountCodeIds);

    for (const codeDoc of codes) await ctx.db.delete("discountCodes", codeDoc._id);
  },
});

/** Enables or disables up to 100 Discount Codes on the same editable Event and schedules an update Notification. */
export const setActiveMany = bulkMemberMutation({
  permission: "discounts:manage",
  audit: {
    table: "discountCodes",
    byActive: { true: "Enabled discount codes", false: "Disabled discount codes" },
  },
  args: {
    discountCodeIds: v.array(v.id("discountCodes")),
    active: v.boolean(),
  },
  handler: async (ctx, { discountCodeIds, active }) => {
    const now = Date.now();
    const codes = await requireEditableDiscountCodes(ctx, discountCodeIds);

    for (const codeDoc of codes)
      await ctx.db.patch("discountCodes", codeDoc._id, { active, updatedAt: now });

    if (codes.length > 0) {
      const event = await ctx.db.get("events", codes[0].eventId);

      if (event) {
        await scheduleEventNotification(ctx, {
          orgId: event.orgId,
          kind: "discount_code.updated",
          event,
          discount: { code: codes[0].code, maxUses: codes[0].maxUses },
          count: codes.length,
          url: eventDashboardUrl(event._id, "settings", "?tab=pricing"),
        });
      }
    }
  },
});

/** Sets the `active` state of a Discount Code on an editable Event and schedules an update Notification. */
export const toggleActive = memberMutation({
  permission: "discounts:manage",
  audit: { action: "Changed discount code availability", table: "discountCodes" },
  args: { discountCodeId: v.id("discountCodes"), active: v.boolean() },
  handler: async (ctx, { discountCodeId, active }) => {
    const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

    if (!codeDoc) throw new ConvexError("Discount code not found");
    const event = await requireEventEditable(ctx, codeDoc.eventId);
    await ctx.db.patch("discountCodes", discountCodeId, { active, updatedAt: Date.now() });

    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "discount_code.updated",
      event,
      discount: { code: codeDoc.code, maxUses: codeDoc.maxUses },
      count: 1,
      url: eventDashboardUrl(event._id, "settings", "?tab=pricing"),
    });
  },
});

async function notifyDiscountDepleted(
  ctx: MutationCtx,
  discountCodeId: Id<"discountCodes">,
): Promise<void> {
  const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

  if (!codeDoc) return;

  const event = await ctx.db.get("events", codeDoc.eventId);

  if (!event) return;

  await scheduleEventNotification(ctx, {
    orgId: event.orgId,
    kind: "discount_code.depleted",
    event,
    discount: { code: codeDoc.code, maxUses: codeDoc.maxUses },
    url: eventDashboardUrl(event._id, "settings", "?tab=pricing"),
  });
}

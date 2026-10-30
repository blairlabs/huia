import { v, ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { mutation, query } from "@/convex/_generated/server";
import { requireEventEditable, requireEventWithMembership } from "@/convex/lib/events";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { eventDashboardUrl, scheduleEventNotification } from "./notifications/notificationTriggers";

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
  }
}

function validateDiscountValue(
  type: Doc<"discountCodes">["type"],
  value: number,
  ticketPriceCents: number,
): void {
  if (type === "percent") {
    if (!Number.isInteger(value)) throw new ConvexError("Percent discount must be a whole number");

    if (value < 1 || value > 100) {
      throw new ConvexError("Percent discount must be between 1 and 100");
    }

    return;
  }

  if (type === "amount") {
    if (!Number.isInteger(value))
      throw new ConvexError("Amount discount must be a whole number of cents");

    if (value < 1) throw new ConvexError("Amount discount must be at least $0.01");

    if (value > ticketPriceCents) {
      throw new ConvexError("Amount discount cannot exceed the ticket price");
    }

    return;
  }

  if (type !== "free") throw new ConvexError("Invalid discount type");
}

function isValidTimestamp(value: number): boolean {
  return Number.isFinite(value) && !Number.isNaN(new Date(value).getTime());
}

function validateValidityWindow(validFrom?: number, validUntil?: number): void {
  if (validFrom !== undefined && !isValidTimestamp(validFrom)) {
    throw new ConvexError("The validity window start must be a valid date and time");
  }

  if (validUntil !== undefined && !isValidTimestamp(validUntil)) {
    throw new ConvexError("The validity window end must be a valid date and time");
  }

  if (validFrom !== undefined && validUntil !== undefined && validFrom >= validUntil) {
    throw new ConvexError("The validity window must end after it starts");
  }
}

function assertDiscountWindowOpen(codeDoc: Doc<"discountCodes">, now: number): void {
  if (codeDoc.validFrom !== undefined && now < codeDoc.validFrom) {
    throw new ConvexError("This discount code is not yet open");
  }

  if (codeDoc.validUntil !== undefined && now >= codeDoc.validUntil) {
    throw new ConvexError("This discount code has expired");
  }
}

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

export async function resolveDiscount(
  ctx: MutationCtx,
  event: Doc<"events">,
  codeString: string,
  releasableHolds: readonly Id<"discountCodes">[] = [],
): Promise<{ codeDoc: Doc<"discountCodes">; finalAmountCents: number }> {
  if (!normalizeCode(codeString)) throw new ConvexError("Discount code is required");

  const codeDoc = await findDiscountCode(ctx, event._id, codeString);

  if (!codeDoc || !codeDoc.active) throw new ConvexError("Invalid or inactive discount code");

  assertDiscountWindowOpen(codeDoc, Date.now());

  const ownHolds = releasableHolds.filter((id) => id === codeDoc._id).length;

  if (codeDoc.maxUses !== undefined && codeDoc.usedCount - ownHolds >= codeDoc.maxUses) {
    throw new ConvexError("This discount code has reached its usage limit");
  }

  return {
    codeDoc,
    finalAmountCents: computeFinalAmountCents(event.ticketPriceCents, codeDoc.type, codeDoc.value),
  };
}

export async function reserveDiscountUse(
  ctx: MutationCtx,
  codeDoc: Doc<"discountCodes">,
): Promise<void> {
  const fresh = await ctx.db.get("discountCodes", codeDoc._id);

  if (!fresh) return;

  if (fresh.maxUses !== undefined && fresh.usedCount >= fresh.maxUses) {
    throw new ConvexError("This discount code has reached its usage limit");
  }

  await ctx.db.patch("discountCodes", fresh._id, {
    usedCount: fresh.usedCount + 1,
    updatedAt: Date.now(),
  });

  if (fresh.maxUses !== undefined && fresh.usedCount + 1 >= fresh.maxUses) {
    await notifyDiscountDepleted(ctx, fresh._id);
  }
}

export async function reserveDiscountUseById(
  ctx: MutationCtx,
  discountCodeId: Id<"discountCodes">,
): Promise<void> {
  const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

  if (!codeDoc) return;
  await reserveDiscountUse(ctx, codeDoc);
}

export async function consumeDiscountUseById(
  ctx: MutationCtx,
  discountCodeId: Id<"discountCodes">,
): Promise<void> {
  const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

  if (!codeDoc) return;
  await ctx.db.patch("discountCodes", codeDoc._id, {
    usedCount: codeDoc.usedCount + 1,
    updatedAt: Date.now(),
  });

  if (codeDoc.maxUses !== undefined && codeDoc.usedCount + 1 >= codeDoc.maxUses) {
    await notifyDiscountDepleted(ctx, codeDoc._id);
  }
}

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

export const listForEvent = query({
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

export const create = mutation({
  args: {
    eventId: v.id("events"),
    code: v.string(),
    type: v.union(v.literal("percent"), v.literal("amount"), v.literal("free")),
    value: v.number(),
    maxUses: v.optional(v.number()),
    validFrom: v.optional(v.number()),
    validUntil: v.optional(v.number()),
    active: v.boolean(),
  },
  handler: async (ctx, args) => {
    const event = await requireEventEditable(ctx, args.eventId);
    const code = normalizeCode(args.code);

    if (!code) throw new ConvexError("Code is required");

    if (args.type !== "free") validateDiscountValue(args.type, args.value, event.ticketPriceCents);

    if (args.maxUses !== undefined && (!Number.isInteger(args.maxUses) || args.maxUses < 1)) {
      throw new ConvexError("Max uses must be a whole number of at least 1");
    }

    validateValidityWindow(args.validFrom, args.validUntil);

    const existing = await ctx.db
      .query("discountCodes")
      .withIndex("by_event_and_code", (q) => q.eq("eventId", args.eventId).eq("code", code))
      .unique();

    if (existing) throw new ConvexError("A discount code with this name already exists");

    return ctx.db.insert("discountCodes", {
      eventId: args.eventId,
      code,
      type: args.type,
      value: args.type === "free" ? 0 : args.value,
      maxUses: args.maxUses,
      validFrom: args.validFrom,
      validUntil: args.validUntil,
      usedCount: 0,
      active: args.active,
      updatedAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    discountCodeId: v.id("discountCodes"),
    code: v.optional(v.string()),
    type: v.optional(v.union(v.literal("percent"), v.literal("amount"), v.literal("free"))),
    value: v.optional(v.number()),
    maxUses: v.optional(v.union(v.number(), v.null())),
    validFrom: v.optional(v.union(v.number(), v.null())),
    validUntil: v.optional(v.union(v.number(), v.null())),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, { discountCodeId, maxUses, validFrom, validUntil, ...rest }) => {
    const codeDoc = await ctx.db.get("discountCodes", discountCodeId);

    if (!codeDoc) throw new ConvexError("Discount code not found");
    const event = await requireEventEditable(ctx, codeDoc.eventId);

    const nextType = rest.type ?? codeDoc.type;
    const nextValue = rest.value ?? codeDoc.value;
    const nextValidFrom = validFrom === undefined ? codeDoc.validFrom : (validFrom ?? undefined);

    const nextValidUntil =
      validUntil === undefined ? codeDoc.validUntil : (validUntil ?? undefined);

    if (nextType !== "free") validateDiscountValue(nextType, nextValue, event.ticketPriceCents);

    validateValidityWindow(nextValidFrom, nextValidUntil);

    const patch: Partial<Doc<"discountCodes">> = { updatedAt: Date.now() };

    if (rest.code !== undefined) {
      const code = normalizeCode(rest.code);

      if (!code) throw new ConvexError("Code is required");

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

    if (rest.active !== undefined) patch.active = rest.active;

    if (maxUses !== undefined) patch.maxUses = maxUses ?? undefined;

    if (validFrom !== undefined) patch.validFrom = validFrom ?? undefined;

    if (validUntil !== undefined) patch.validUntil = validUntil ?? undefined;

    if (nextType === "free") patch.value = 0;

    if (maxUses !== undefined && maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) {
      throw new ConvexError("Max uses must be a whole number of at least 1");
    }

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

export const remove = mutation({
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
  ctx: MutationCtx,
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

export const removeMany = mutation({
  args: { discountCodeIds: v.array(v.id("discountCodes")) },
  handler: async (ctx, { discountCodeIds }) => {
    const codes = await requireEditableDiscountCodes(ctx, discountCodeIds);

    for (const codeDoc of codes) await ctx.db.delete("discountCodes", codeDoc._id);
  },
});

export const setActiveMany = mutation({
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

export const toggleActive = mutation({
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

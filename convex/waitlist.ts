import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { z } from "zod";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { requireEventWithMembership, requirePublicEventBySlug } from "./lib/events";
import { isAcceptingRegistrations, isWaitlistStatus } from "@/shared/event-status";
import { CAPPED_LIST_READ_LIMIT, toCappedList } from "@/shared/capped-list";
import { zid } from "convex-helpers/server/zod4";
import { attendeeEmailSchema, attendeeNameSchema, attendeeSchema } from "@/shared/attendee";
import { convexErrorMessageSchema } from "@/shared/convex-error";
import { parseOrThrow, zMutation } from "./lib/zodMutations";
import { sendEmail } from "./lib/resend";
import { eventDashboardUrl, scheduleEventNotification } from "./notifications/notificationTriggers";

const EXPORT_PAGE_LIMIT = 500;
const EXPORT_SELECTED_LIMIT = 500;
const IMPORT_BATCH_LIMIT = 100;
const BULK_MUTATION_LIMIT = 100;
const NOTIFICATION_BATCH_LIMIT = 50;

function importErrorMessage(cause: unknown): string {
  const data = cause instanceof ConvexError ? convexErrorMessageSchema.safeParse(cause.data) : null;

  if (data?.success && data.data.trim()) return data.data;

  return cause instanceof Error ? cause.message : "Import failed";
}

async function requireOrganiserForEntry(ctx: MutationCtx, entryId: Id<"waitlistEntries">) {
  const entry = await ctx.db.get("waitlistEntries", entryId);

  if (!entry) throw new ConvexError("Waitlist entry not found");
  const event = await requireEventWithMembership(ctx, entry.eventId);

  return { entry, event };
}

async function ensureEmailAvailable(
  ctx: MutationCtx,
  eventId: Id<"events">,
  email: string,
  excludeEntryId?: Id<"waitlistEntries">,
) {
  const existing = await ctx.db
    .query("waitlistEntries")
    .withIndex("by_event_and_email", (q) => q.eq("eventId", eventId).eq("email", email))
    .unique();

  if (existing && existing._id !== excludeEntryId) {
    throw new ConvexError("A waitlist entry with this email already exists");
  }
}

async function queueNotificationsIfAccepting(ctx: MutationCtx, event: Doc<"events">) {
  if (!isAcceptingRegistrations(event.status)) return;
  await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, {
    eventId: event._id,
  });
}

export const join = zMutation({
  args: z.object({
    eventSlug: z.string(),
    name: attendeeNameSchema,
    email: attendeeEmailSchema,
  }),
  handler: async (ctx, args) => {
    const { event } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!isWaitlistStatus(event.status)) {
      throw new ConvexError("Waitlist is not open for this event");
    }

    const { name, email } = args;
    const now = Date.now();

    const existing = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event_and_email", (q) => q.eq("eventId", event._id).eq("email", email))
      .unique();

    if (existing) {
      return { entryId: existing._id, alreadyJoined: true };
    }

    const entryId = await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name,
      email,
      updatedAt: now,
    });

    await ctx.db.patch("events", event._id, { waitlistCount: event.waitlistCount + 1 });

    const updated = await ctx.db.get("events", event._id);

    if (updated) {
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "waitlist.joined",
        event: updated,
        person: name,
        url: eventDashboardUrl(event._id, "waitlist"),
      });
    }

    return { entryId, alreadyJoined: false };
  },
});

export const listForEvent = query({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const event = await requireEventWithMembership(ctx, eventId);

    const overRead = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("desc")
      .take(CAPPED_LIST_READ_LIMIT);

    return toCappedList(overRead, event.waitlistCount);
  },
});

export const exportPage = query({
  args: {
    eventId: v.id("events"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);

    if (paginationOpts.numItems > EXPORT_PAGE_LIMIT) {
      throw new ConvexError(
        `Cannot export more than ${EXPORT_PAGE_LIMIT} waitlist entries at once`,
      );
    }

    return await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .order("asc")
      .paginate(paginationOpts);
  },
});

export const exportByIds = query({
  args: {
    eventId: v.id("events"),
    entryIds: v.array(v.id("waitlistEntries")),
  },
  handler: async (ctx, { eventId, entryIds }) => {
    await requireEventWithMembership(ctx, eventId);

    if (entryIds.length > EXPORT_SELECTED_LIMIT) {
      throw new ConvexError(
        `Cannot export more than ${EXPORT_SELECTED_LIMIT} selected waitlist entries at once`,
      );
    }

    const entries = await Promise.all(entryIds.map((id) => ctx.db.get("waitlistEntries", id)));
    const rows: Doc<"waitlistEntries">[] = [];

    for (const entry of entries) {
      if (!entry) continue;

      if (entry.eventId !== eventId) {
        throw new ConvexError("Waitlist entries must belong to the same event");
      }

      rows.push(entry);
    }

    return rows;
  },
});

export const importBatch = mutation({
  args: {
    eventId: v.id("events"),
    rows: v.array(
      v.object({
        rowNumber: v.number(),
        name: v.string(),
        email: v.string(),
      }),
    ),
  },
  handler: async (ctx, { eventId, rows }) => {
    const event = await requireEventWithMembership(ctx, eventId);

    if (rows.length > IMPORT_BATCH_LIMIT) {
      throw new ConvexError(
        `Cannot import more than ${IMPORT_BATCH_LIMIT} waitlist entries at once`,
      );
    }

    const seenEmails = new Set<string>();
    const failed: { rowNumber: number; email: string; reason: string }[] = [];
    const candidates: { rowNumber: number; name: string; email: string }[] = [];

    for (const row of rows) {
      try {
        const attendee = parseOrThrow(attendeeSchema, { name: row.name, email: row.email });

        if (seenEmails.has(attendee.email)) throw new ConvexError("Duplicate email in CSV");
        seenEmails.add(attendee.email);
        candidates.push({ rowNumber: row.rowNumber, ...attendee });
      } catch (err) {
        failed.push({
          rowNumber: row.rowNumber,
          email: row.email.trim().toLowerCase(),
          reason: importErrorMessage(err),
        });
      }
    }

    const now = Date.now();
    let imported = 0;

    for (const candidate of candidates) {
      const existing = await ctx.db
        .query("waitlistEntries")
        .withIndex("by_event_and_email", (q) =>
          q.eq("eventId", eventId).eq("email", candidate.email),
        )
        .unique();

      if (existing) {
        failed.push({
          rowNumber: candidate.rowNumber,
          email: candidate.email,
          reason: "A waitlist entry with this email already exists",
        });
        continue;
      }

      await ctx.db.insert("waitlistEntries", {
        eventId,
        name: candidate.name,
        email: candidate.email,
        updatedAt: now,
      });
      imported += 1;
    }

    if (imported > 0) {
      await ctx.db.patch("events", event._id, { waitlistCount: event.waitlistCount + imported });
      await queueNotificationsIfAccepting(ctx, event);

      const updated = await ctx.db.get("events", event._id);

      if (updated) {
        await scheduleEventNotification(ctx, {
          orgId: event.orgId,
          kind: "waitlist.imported",
          event: updated,
          count: imported,
          url: eventDashboardUrl(event._id, "waitlist"),
        });
      }
    }

    return { imported, failed };
  },
});

export const update = zMutation({
  args: z.object({
    entryId: zid("waitlistEntries"),
    name: attendeeNameSchema,
    email: attendeeEmailSchema,
  }),
  handler: async (ctx, { entryId, ...attendee }) => {
    const { entry, event } = await requireOrganiserForEntry(ctx, entryId);
    await ensureEmailAvailable(ctx, entry.eventId, attendee.email, entryId);
    const emailChanged = attendee.email !== entry.email;

    const patch: Partial<Doc<"waitlistEntries">> = {
      name: attendee.name,
      email: attendee.email,
      updatedAt: Date.now(),
    };

    if (emailChanged) {
      patch.notificationQueuedAt = undefined;
      patch.notifiedAt = undefined;
      patch.notificationError = undefined;
    }

    await ctx.db.patch("waitlistEntries", entryId, patch);

    if (emailChanged) await queueNotificationsIfAccepting(ctx, event);
  },
});

export const remove = mutation({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, { entryId }) => {
    const { entry, event } = await requireOrganiserForEntry(ctx, entryId);
    await ctx.db.delete("waitlistEntries", entryId);
    await ctx.db.patch("events", event._id, {
      waitlistCount: Math.max(0, event.waitlistCount - 1),
      updatedAt: Date.now(),
    });

    const updated = await ctx.db.get("events", event._id);

    if (updated) {
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "waitlist.entry_deleted",
        event: updated,
        person: entry.name,
        url: eventDashboardUrl(event._id, "waitlist"),
      });
    }
  },
});

export const removeMany = mutation({
  args: { entryIds: v.array(v.id("waitlistEntries")) },
  handler: async (ctx, { entryIds }) => {
    if (entryIds.length === 0) return;

    if (entryIds.length > BULK_MUTATION_LIMIT) {
      throw new ConvexError(
        `Cannot delete more than ${BULK_MUTATION_LIMIT} waitlist entries at once`,
      );
    }

    const entries = (
      await Promise.all(
        [...new Set(entryIds)].map((entryId) => ctx.db.get("waitlistEntries", entryId)),
      )
    ).filter((entry) => entry !== null);

    if (entries.length === 0) return;

    const event = await requireEventWithMembership(ctx, entries[0].eventId);

    for (const entry of entries) {
      if (entry.eventId !== event._id) {
        throw new ConvexError("Waitlist entries must belong to the same event");
      }

      await ctx.db.delete("waitlistEntries", entry._id);
    }

    await ctx.db.patch("events", event._id, {
      waitlistCount: Math.max(0, event.waitlistCount - entries.length),
      updatedAt: Date.now(),
    });

    const updated = await ctx.db.get("events", event._id);

    if (updated) {
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "waitlist.entry_deleted",
        event: updated,
        person: entries.length === 1 ? entries[0].name : undefined,
        count: entries.length,
        url: eventDashboardUrl(event._id, "waitlist"),
      });
    }
  },
});

export const queueNotificationBatch = internalMutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const now = Date.now();

    const entries = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event_and_notification_queued_at", (q) =>
        q.eq("eventId", eventId).eq("notificationQueuedAt", undefined),
      )
      .take(NOTIFICATION_BATCH_LIMIT);

    for (const entry of entries) {
      if (entry.notifiedAt !== undefined) {
        await ctx.db.patch("waitlistEntries", entry._id, {
          notificationQueuedAt: entry.notifiedAt,
        });
        continue;
      }

      await ctx.db.patch("waitlistEntries", entry._id, {
        notificationQueuedAt: now,
        notificationError: undefined,
        updatedAt: now,
      });
      await ctx.scheduler.runAfter(0, internal.communications.emails.sendWaitlistOpen, {
        entryId: entry._id,
      });
    }

    if (entries.length === NOTIFICATION_BATCH_LIMIT) {
      await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, { eventId });
    }
  },
});

export const queueWaitlistOpenEmail = internalMutation({
  args: {
    entryId: v.id("waitlistEntries"),
    email: v.string(),
    notificationQueuedAt: v.number(),
    to: v.string(),
    replyTo: v.union(v.string(), v.null()),
    subject: v.string(),
    html: v.string(),
  },
  handler: async (ctx, args) => {
    const entry = await ctx.db.get("waitlistEntries", args.entryId);

    if (
      !entry ||
      entry.notifiedAt !== undefined ||
      entry.email !== args.email ||
      entry.notificationQueuedAt !== args.notificationQueuedAt
    ) {
      return;
    }

    await sendEmail(ctx, {
      to: args.to,
      replyTo: args.replyTo,
      subject: args.subject,
      html: args.html,
      idempotencyKey: `waitlist-open:${entry._id}:${args.notificationQueuedAt}`,
    });
    const now = Date.now();
    await ctx.db.patch("waitlistEntries", entry._id, {
      notifiedAt: now,
      notificationError: undefined,
      updatedAt: now,
    });
  },
});

export const markNotificationFailed = internalMutation({
  args: { entryId: v.id("waitlistEntries"), error: v.string() },
  handler: async (ctx, { entryId, error }) => {
    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry || entry.notifiedAt !== undefined) return;
    await ctx.db.patch("waitlistEntries", entryId, {
      notificationQueuedAt: undefined,
      notificationError: error.slice(0, 500),
      updatedAt: Date.now(),
    });
  },
});

export const releaseQueuedNotification = internalMutation({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, { entryId }) => {
    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry || entry.notifiedAt !== undefined) return;
    await ctx.db.patch("waitlistEntries", entryId, {
      notificationQueuedAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

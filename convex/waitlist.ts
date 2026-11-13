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
import { personEmailSchema, personNameSchema, personSchema } from "@/shared/person";
import { parseOrThrow, userFacingErrorMessage, zMutation } from "./lib/zodMutations";
import { sendEmail } from "./lib/resend";
import { eventDashboardUrl, scheduleEventNotification } from "./notifications/notificationTriggers";

const EXPORT_PAGE_LIMIT = 500;
const EXPORT_SELECTED_LIMIT = 500;
const IMPORT_BATCH_LIMIT = 100;
const BULK_MUTATION_LIMIT = 100;
const NOTIFICATION_BATCH_LIMIT = 50;

type WaitlistNotificationEntry = {
  notificationQueuedAt?: number;
  notifiedAt?: number;
  notificationError?: string;
};

export type WaitlistNotificationState =
  | { kind: "idle" }
  | { kind: "queued"; queuedAt: number }
  | { kind: "notified"; notifiedAt: number }
  | { kind: "failed"; error: string };

export type WaitlistNotificationEvent =
  | { kind: "queue"; at: number }
  | { kind: "send-succeeded"; at: number; queuedAt: number }
  | { kind: "send-failed"; at: number; error: string }
  | { kind: "release"; at: number }
  | { kind: "email-changed"; at: number };

type WaitlistNotificationFields = {
  notificationQueuedAt: number | undefined;
  notifiedAt: number | undefined;
  notificationError: string | undefined;
  updatedAt: number;
};

export type WaitlistNotificationTransition =
  | { kind: "applied"; state: WaitlistNotificationState; fields: WaitlistNotificationFields }
  | { kind: "ignored"; state: WaitlistNotificationState; event: WaitlistNotificationEvent["kind"] };

export function deriveWaitlistNotificationState(
  entry: WaitlistNotificationEntry,
): WaitlistNotificationState {
  if (entry.notifiedAt !== undefined) return { kind: "notified", notifiedAt: entry.notifiedAt };

  if (entry.notificationQueuedAt !== undefined) {
    return { kind: "queued", queuedAt: entry.notificationQueuedAt };
  }

  if (entry.notificationError !== undefined)
    return { kind: "failed", error: entry.notificationError };

  return { kind: "idle" };
}

export function transitionWaitlistNotification(
  state: WaitlistNotificationState,
  event: WaitlistNotificationEvent,
): WaitlistNotificationTransition {
  switch (event.kind) {
    case "queue": {
      if (state.kind === "queued" || state.kind === "notified") {
        return { kind: "ignored", state, event: event.kind };
      }

      return {
        kind: "applied",
        state: { kind: "queued", queuedAt: event.at },
        fields: {
          notificationQueuedAt: event.at,
          notifiedAt: undefined,
          notificationError: undefined,
          updatedAt: event.at,
        },
      };
    }

    case "send-succeeded": {
      if (state.kind !== "queued" || state.queuedAt !== event.queuedAt) {
        return { kind: "ignored", state, event: event.kind };
      }

      return {
        kind: "applied",
        state: { kind: "notified", notifiedAt: event.at },
        fields: {
          notificationQueuedAt: state.queuedAt,
          notifiedAt: event.at,
          notificationError: undefined,
          updatedAt: event.at,
        },
      };
    }

    case "send-failed": {
      if (state.kind === "notified") return { kind: "ignored", state, event: event.kind };

      const error = event.error.slice(0, 500);

      return {
        kind: "applied",
        state: { kind: "failed", error },
        fields: {
          notificationQueuedAt: undefined,
          notifiedAt: undefined,
          notificationError: error,
          updatedAt: event.at,
        },
      };
    }

    case "release": {
      if (state.kind !== "queued") return { kind: "ignored", state, event: event.kind };

      return {
        kind: "applied",
        state: { kind: "idle" },
        fields: {
          notificationQueuedAt: undefined,
          notifiedAt: undefined,
          notificationError: undefined,
          updatedAt: event.at,
        },
      };
    }

    case "email-changed": {
      return {
        kind: "applied",
        state: { kind: "idle" },
        fields: {
          notificationQueuedAt: undefined,
          notifiedAt: undefined,
          notificationError: undefined,
          updatedAt: event.at,
        },
      };
    }
  }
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
    name: personNameSchema,
    email: personEmailSchema,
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
        const person = parseOrThrow(personSchema, { name: row.name, email: row.email });

        if (seenEmails.has(person.email)) throw new ConvexError("Duplicate email in CSV");
        seenEmails.add(person.email);
        candidates.push({ rowNumber: row.rowNumber, ...person });
      } catch (err) {
        failed.push({
          rowNumber: row.rowNumber,
          email: row.email.trim().toLowerCase(),
          reason: userFacingErrorMessage(err, "Could not import waitlist entry"),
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
    name: personNameSchema,
    email: personEmailSchema,
  }),
  handler: async (ctx, { entryId, ...person }) => {
    const { entry, event } = await requireOrganiserForEntry(ctx, entryId);
    await ensureEmailAvailable(ctx, entry.eventId, person.email, entryId);
    const now = Date.now();
    const emailChanged = person.email !== entry.email;

    const patch: Partial<Doc<"waitlistEntries">> = {
      name: person.name,
      email: person.email,
      updatedAt: now,
    };

    if (emailChanged) {
      const transition = transitionWaitlistNotification(deriveWaitlistNotificationState(entry), {
        kind: "email-changed",
        at: now,
      });

      if (transition.kind === "applied") {
        patch.notificationQueuedAt = transition.fields.notificationQueuedAt;
        patch.notifiedAt = transition.fields.notifiedAt;
        patch.notificationError = transition.fields.notificationError;
      }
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

    let queued = 0;

    for (const entry of entries) {
      const transition = transitionWaitlistNotification(deriveWaitlistNotificationState(entry), {
        kind: "queue",
        at: now,
      });

      if (transition.kind === "ignored") continue;

      await ctx.db.patch("waitlistEntries", entry._id, transition.fields);
      await ctx.scheduler.runAfter(0, internal.communications.emails.sendWaitlistOpen, {
        entryId: entry._id,
      });
      queued += 1;
    }

    if (entries.length === NOTIFICATION_BATCH_LIMIT && queued > 0) {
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

    if (!entry || entry.email !== args.email) return;

    const transition = transitionWaitlistNotification(deriveWaitlistNotificationState(entry), {
      kind: "send-succeeded",
      at: Date.now(),
      queuedAt: args.notificationQueuedAt,
    });

    if (transition.kind === "ignored") return;

    await sendEmail(ctx, {
      to: args.to,
      replyTo: args.replyTo,
      subject: args.subject,
      html: args.html,
      idempotencyKey: `waitlist-open:${entry._id}:${args.notificationQueuedAt}`,
    });
    await ctx.db.patch("waitlistEntries", entry._id, transition.fields);
  },
});

export const markNotificationFailed = internalMutation({
  args: { entryId: v.id("waitlistEntries"), error: v.string() },
  handler: async (ctx, { entryId, error }) => {
    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry) return;

    const transition = transitionWaitlistNotification(deriveWaitlistNotificationState(entry), {
      kind: "send-failed",
      at: Date.now(),
      error,
    });

    if (transition.kind === "ignored") return;

    await ctx.db.patch("waitlistEntries", entryId, transition.fields);
  },
});

export const releaseQueuedNotification = internalMutation({
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, { entryId }) => {
    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry) return;

    const transition = transitionWaitlistNotification(deriveWaitlistNotificationState(entry), {
      kind: "release",
      at: Date.now(),
    });

    if (transition.kind === "ignored") return;

    await ctx.db.patch("waitlistEntries", entryId, transition.fields);
  },
});

import {
  bulkMemberMutation,
  memberMutation,
  memberQuery,
  verifiedSubmissionAction,
  zMemberMutation,
} from "@/convex/lib/functions";
import { addRegistrationCounts, withRegistrationCounts } from "@/convex/lib/registrationCounts";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation } from "@/convex/_generated/server";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { MemberContext } from "@/convex/lib/auth";
import { commitTransition } from "@/convex/lib/commitTransition";
import type { CommittedTransition } from "@/convex/lib/commitTransition";
import { requireEventWithMembership, requirePublicEventBySlug } from "@/convex/lib/events";
import { isOpenStatus } from "@/shared/event-status";
import {
  canEmailWaitlist,
  canJoinWaitlist,
  notificationBatch,
  notificationBatchSend,
  queueWaitlistEmails,
  readWaitlistOpening,
  WAITLIST_EMAIL_INTERVAL_MS,
  waitlistEmailReason,
  waitlistEntriesToldBy,
} from "@/convex/lib/waitlistEmails";
import type { NotificationBatch, WaitlistEmailReason } from "@/convex/lib/waitlistEmails";
import {
  assertTablePageSize,
  emptyPage,
  paginateToExactEnd,
  personIndexFields,
  searchableTerm,
} from "@/convex/lib/tablePages";
import { sortOrderSchema, waitlistSortSchema } from "@/shared/table-page";
import type { WaitlistSort } from "@/shared/table-page";
import { zodToConvex } from "convex-helpers/server/zod4";
import { paginator } from "convex-helpers/server/pagination";
import schema from "@/convex/schema";
import { personEmailSchema, personNameSchema, personSchema } from "@/shared/person";
import { updateWaitlistEntryArgs } from "@/shared/waitlist";
import { firstZodIssueMessage, zInternalMutation } from "@/convex/lib/zodMutations";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { allowlistGate, runWithAllowlist } from "@/convex/lib/allowlist";
import type { AllowlistRefusal } from "@/shared/allowlist";
import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import * as Match from "effect/Match";
import * as Result from "effect/Result";
import { sendEmail } from "@/convex/lib/resend";
import { writeLog } from "@/convex/lib/log";
import { errorLogFields } from "@/shared/error-log-fields";
import {
  checkVerificationCodeFor,
  consumeVerificationCode,
  usedVerificationCodeRejected,
} from "@/convex/lib/verificationCodes";
import { verificationCodeSchema } from "@/shared/verification-code";
import { emailSuppressionFailureReason } from "@/shared/email-suppression";
import {
  waitlistNotificationError,
  waitlistNotificationFailure,
} from "@/shared/waitlist-notification-failure";
import type { WaitlistNotificationFailure } from "@/shared/waitlist-notification-failure";
import { waitlistNotificationFailureValidator } from "@/convex/tables/events";
import {
  eventDashboardUrl,
  scheduleEventNotification,
} from "@/convex/notifications/notificationTriggers";
import { applied, ignored } from "@/shared/state-machine";
import type { TransitionResult } from "@/shared/state-machine";
import { casesHandled, shouldNeverHappen } from "@/shared/defects";

const EXPORT_PAGE_LIMIT = 500;
const EXPORT_SELECTED_LIMIT = 500;
const IMPORT_BATCH_LIMIT = 100;
const BULK_MUTATION_LIMIT = 100;

/** Maximum number of Waitlist Entries queued for opening notification emails per batch mutation. */
export const NOTIFICATION_BATCH_LIMIT = 50;

/** How long a notification batch may take before it counts as stalled; a full one takes a few seconds. */
const STALLED_NOTIFICATION_BATCH_MS = 2 * 60 * 1000;

/** How often a notification batch is tried before the entries it never emailed are marked failed. */
const NOTIFICATION_BATCH_ATTEMPTS = 3;

/** Shortest wait before a follow-up, so people told seconds apart share one instead of getting a job each. */
const MIN_FOLLOW_UP_DELAY_MS = 60 * 1000;

type WaitlistNotificationEntry = Pick<
  Doc<"waitlistEntries">,
  "notificationQueuedAt" | "notifiedAt" | "notificationFailure" | "notificationError"
>;

/** Derived notification lifecycle state for a Waitlist Entry (`idle`, `queued`, `notified`, or `failed`). `notifiedAt` is when the person was last told, which a later email being queued or failing does not change. */
export type WaitlistNotificationState =
  | { kind: "idle" }
  | { kind: "queued"; queuedAt: number; notifiedAt: number | null }
  | { kind: "notified"; notifiedAt: number }
  | { kind: "failed"; failure: WaitlistNotificationFailure; notifiedAt: number | null };

/** State-machine event representing a Waitlist Entry notification lifecycle change. */
export type WaitlistNotificationEvent =
  | { type: "notification-queued"; at: number }
  | { type: "email-handed-off"; at: number; queuedAt: number }
  | { type: "send-failed"; at: number; queuedAt: number; failure: WaitlistNotificationFailure }
  | { type: "queue-released"; at: number; queuedAt: number }
  | { type: "email-changed"; at: number };

type WaitlistNotificationFields = {
  [
    Field in keyof Required<Omit<WaitlistNotificationEntry, "notificationError">>
  ]: WaitlistNotificationEntry[Field];
} & {
  /** Only ever cleared: failures are written to `notificationFailure`. */
  notificationError: undefined;
} & Pick<Doc<"waitlistEntries">, "updatedAt">;

/** Transition result carrying the next `WaitlistNotificationState` and patched database fields when applied. */
export type WaitlistNotificationTransition = TransitionResult<
  WaitlistNotificationState,
  WaitlistNotificationFields
>;

/** Derive the `WaitlistNotificationState` from a Waitlist Entry document using `notificationQueuedAt`, recorded failure, then `notifiedAt` precedence. */
export function deriveWaitlistNotificationState(
  entry: WaitlistNotificationEntry,
): WaitlistNotificationState {
  const notifiedAt = entry.notifiedAt ?? null;

  if (entry.notificationQueuedAt !== undefined) {
    return { kind: "queued", queuedAt: entry.notificationQueuedAt, notifiedAt };
  }

  const failure = waitlistNotificationFailure(entry);

  if (failure !== null) return { kind: "failed", failure, notifiedAt };

  return toldState(notifiedAt);
}

function toldState(notifiedAt: number | null): WaitlistNotificationState {
  return notifiedAt === null ? { kind: "idle" } : { kind: "notified", notifiedAt };
}

/** Map a `WaitlistNotificationState` and timestamp to `waitlistEntries` patch fields, clearing fields for inactive states. */
export function waitlistNotificationFields(
  state: WaitlistNotificationState,
  at: number,
): WaitlistNotificationFields {
  return {
    notificationQueuedAt: state.kind === "queued" ? state.queuedAt : undefined,
    notifiedAt: state.kind === "idle" ? undefined : (state.notifiedAt ?? undefined),
    notificationFailure: state.kind === "failed" ? state.failure : undefined,
    notificationError: undefined,
    updatedAt: at,
  };
}

function moveTo(state: WaitlistNotificationState, at: number): WaitlistNotificationTransition {
  return applied(state, waitlistNotificationFields(state, at));
}

function isQueuedWith(
  state: WaitlistNotificationState,
  queuedAt: number,
): state is Extract<WaitlistNotificationState, { kind: "queued" }> {
  return state.kind === "queued" && state.queuedAt === queuedAt;
}

/** Apply a `WaitlistNotificationEvent` to the current `WaitlistNotificationState`, ignoring stale queued timestamps and no-op transitions. */
export function transitionWaitlistNotification(
  state: WaitlistNotificationState,
  event: WaitlistNotificationEvent,
): WaitlistNotificationTransition {
  switch (event.type) {
    case "notification-queued":
      return state.kind === "queued"
        ? ignored(state)
        : moveTo(
            {
              kind: "queued",
              queuedAt: event.at,
              notifiedAt: state.kind === "idle" ? null : state.notifiedAt,
            },
            event.at,
          );
    case "email-handed-off":
      return isQueuedWith(state, event.queuedAt)
        ? moveTo({ kind: "notified", notifiedAt: event.at }, event.at)
        : ignored(state);
    case "send-failed":
      return isQueuedWith(state, event.queuedAt)
        ? moveTo({ kind: "failed", failure: event.failure, notifiedAt: state.notifiedAt }, event.at)
        : ignored(state);
    case "queue-released":
      return isQueuedWith(state, event.queuedAt)
        ? moveTo(toldState(state.notifiedAt), event.at)
        : ignored(state);
    case "email-changed":
      return moveTo({ kind: "idle" }, event.at);
    default:
      return casesHandled(event);
  }
}

async function applyWaitlistNotificationEvent(
  ctx: MutationCtx,
  entry: Doc<"waitlistEntries">,
  event: WaitlistNotificationEvent,
): Promise<CommittedTransition<WaitlistNotificationState, WaitlistNotificationFields>> {
  const committed = await commitTransition(
    transitionWaitlistNotification(deriveWaitlistNotificationState(entry), event),
    async (fields) => await ctx.db.patch("waitlistEntries", entry._id, fields),
  );

  if (Result.isFailure(committed)) {
    return shouldNeverHappen(
      `Waitlist notification transitions are never refused (waitlist entry ${entry._id}, event ${event.type}): ${committed.failure.reason}`,
      committed.failure,
    );
  }

  return committed.success;
}

/** Project a Waitlist Entry document into its serialisable client snapshot with derived notification status and nullable timestamps. */
export function waitlistEntrySnapshot(entry: Doc<"waitlistEntries">) {
  return {
    id: entry._id,
    eventId: entry.eventId,
    name: entry.name,
    email: entry.email,
    notificationStatus: deriveWaitlistNotificationState(entry).kind,
    notificationQueuedAt: entry.notificationQueuedAt ?? null,
    notifiedAt: entry.notifiedAt ?? null,
    notificationError: waitlistNotificationError(entry),
    createdAt: entry._creationTime,
    updatedAt: entry.updatedAt,
  };
}

/**
 * Schedule the action that emails `batch`, and a later mutation that resumes the batch if the action crashes.
 *
 * Convex runs a scheduled action at most once but a scheduled mutation exactly once, so the batch always ends, and the sweep always goes on.
 */
async function startNotificationBatch(ctx: MutationCtx, batch: NotificationBatch) {
  const resumeJobId = await ctx.scheduler.runAfter(
    STALLED_NOTIFICATION_BATCH_MS,
    internal.waitlist.resumeNotificationBatch,
    batch,
  );

  await ctx.scheduler.runAfter(0, internal.communications.emails.sendWaitlistOpenBatch, {
    ...batch,
    resumeJobId,
  });
}

/** Load the batch's entries that are still queued by it: not yet emailed, failed, removed or changed. */
async function unsentBatchEntries(ctx: MutationCtx, batch: NotificationBatch) {
  const entries = await Promise.all(
    batch.entryIds.map((entryId) => ctx.db.get("waitlistEntries", entryId)),
  );

  return entries.filter(
    (entry): entry is Doc<"waitlistEntries"> =>
      entry !== null &&
      isQueuedWith(deriveWaitlistNotificationState(entry), batch.notificationQueuedAt),
  );
}

async function continueNotificationSweep(ctx: MutationCtx, batch: NotificationBatch) {
  if (batch.nextCursor === null) return;

  await ctx.scheduler.runAfter(0, internal.waitlist.queueNotificationBatch, {
    eventId: batch.eventId,
    reason: batch.reason,
    cursor: batch.nextCursor,
    ...(batch.toldAfter === undefined ? null : { toldAfter: batch.toldAfter }),
    ...(batch.forOpenedAt === undefined ? null : { forOpenedAt: batch.forOpenedAt }),
  });
}

/**
 * Release the entries a batch never emailed because the Event closed or filled, and start a new sweep if it can email its Waitlist again already.
 *
 * The change that let it do so queued a sweep of its own, but that one may have run while these entries still counted as queued, and passed them by. The new sweep starts from the front, so they still go before people who joined later.
 */
async function releaseNotificationBatch(
  ctx: MutationCtx,
  batch: NotificationBatch,
  unsent: Doc<"waitlistEntries">[],
  event: Doc<"events"> | null,
) {
  const now = Date.now();

  for (const entry of unsent) {
    await applyWaitlistNotificationEvent(ctx, entry, {
      type: "queue-released",
      at: now,
      queuedAt: batch.notificationQueuedAt,
    });
  }

  if (event) await queueWaitlistEmails(ctx, event, batch.reason);
}

async function queueEntryEmails(
  ctx: MutationCtx,
  event: Doc<"events">,
  entryIds: readonly Id<"waitlistEntries">[],
  reason: WaitlistEmailReason,
): Promise<Set<Id<"waitlistEntries">>> {
  const queued = new Set<Id<"waitlistEntries">>();

  if (!canEmailWaitlist(await withRegistrationCounts(ctx, event))) return queued;

  const now = Date.now();

  for (const entryId of entryIds) {
    const entry = await ctx.db.get("waitlistEntries", entryId);

    if (!entry) continue;

    const transition = await applyWaitlistNotificationEvent(ctx, entry, {
      type: "notification-queued",
      at: now,
    });

    if (transition.outcome !== "applied") continue;

    queued.add(entryId);
  }

  if (queued.size > 0) {
    await startNotificationBatch(ctx, {
      eventId: event._id,
      reason,
      entryIds: [...queued],
      notificationQueuedAt: now,
      attempt: 1,
      nextCursor: null,
    });
  }

  return queued;
}

async function requireOrganiserForEntry(
  ctx: MutationCtx & Pick<MemberContext, "org" | "can">,
  entryId: Id<"waitlistEntries">,
) {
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

/** Complete a verified public Waitlist Entry join, checking the Allowlist for new entries only, then inserting a new entry or keeping the one already there. */
export const completeJoin = zInternalMutation({
  args: z.object({
    eventSlug: z.string(),
    name: personNameSchema,
    email: personEmailSchema,
    verificationCode: verificationCodeSchema,
    verificationRequest: z.string(),
    allowlistRevision: z.number().nullable(),
  }),
  handler: async (ctx, { allowlistRevision, ...args }) => {
    const { event } = await requirePublicEventBySlug(ctx, args.eventSlug);

    if (!canJoinWaitlist(await withRegistrationCounts(ctx, event))) {
      throw new ConvexError(
        isOpenStatus(event.status)
          ? "A spot is available. Register now."
          : "Waitlist is not open for this event",
      );
    }

    const { name, email } = args;
    const now = Date.now();

    const check = await checkVerificationCodeFor(
      ctx,
      {
        eventId: event._id,
        email,
        code: args.verificationCode,
        request: args.verificationRequest,
      },
      "waitlist-join",
    );

    if (check.kind === "code-rejected") return check;

    if (check.kind === "replayed") {
      const { entryId, alreadyJoined } = check.outcome;

      if (!(await ctx.db.get("waitlistEntries", entryId))) return usedVerificationCodeRejected();

      return { kind: "joined" as const, entryId, alreadyJoined };
    }

    const existing = await ctx.db
      .query("waitlistEntries")
      .withIndex("by_event_and_email", (q) => q.eq("eventId", event._id).eq("email", email))
      .unique();

    const gate = existing
      ? null
      : await allowlistGate(ctx, event, email, check.verificationCodeId, allowlistRevision);

    if (gate) return gate;

    if (existing) {
      await consumeVerificationCode(ctx, check.verificationCodeId, {
        flow: "waitlist-join",
        entryId: existing._id,
        alreadyJoined: true,
      });

      return { kind: "joined" as const, entryId: existing._id, alreadyJoined: true };
    }

    const entryId = await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name,
      email,
      ...personIndexFields(name, email),
      updatedAt: now,
    });

    await addRegistrationCounts(ctx, event._id, { waitlistCount: 1 });
    await consumeVerificationCode(ctx, check.verificationCodeId, {
      flow: "waitlist-join",
      entryId,
      alreadyJoined: false,
    });

    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "waitlist.joined",
      event,
      person: name,
      url: eventDashboardUrl(event._id, "waitlist"),
    });

    return { kind: "joined" as const, entryId, alreadyJoined: false };
  },
});

type JoinResult =
  | VerificationCodeRejected
  | AllowlistRefusal
  | { kind: "joined"; entryId: Id<"waitlistEntries">; alreadyJoined: boolean };

/** Public action to join an Event's Waitlist with Verification code and Allowlist enforcement. */
export const join = verifiedSubmissionAction({
  args: {
    eventSlug: v.string(),
    name: v.string(),
    email: v.string(),
    verificationCode: v.string(),
    verificationRequest: v.string(),
  },
  emailArg: "email",
  handler: async (ctx, args): Promise<JoinResult> =>
    await runConvexAction(
      runWithAllowlist(
        ctx,
        async (allowlistRevision) =>
          await ctx.runMutation(internal.waitlist.completeJoin, { ...args, allowlistRevision }),
      ),
      casesHandled,
    ),
});

/** Paginate Waitlist Entries for an Event ordered by name, email, or join time for members with `waitlist:manage` permission. */
export const listPage = memberQuery({
  permission: "waitlist:manage",
  args: {
    eventId: v.id("events"),
    sort: zodToConvex(waitlistSortSchema),
    order: zodToConvex(sortOrderSchema),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { eventId, sort, order, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);

    return await paginateToExactEnd(
      (opts) => entriesSortedBy(ctx, eventId, sort).order(order).paginate(opts),
      paginationOpts,
    );
  },
});

/** Search an Event's Waitlist Entries by name or email, returning an empty page when the normalised query is blank. */
export const searchPage = memberQuery({
  permission: "waitlist:manage",
  args: { eventId: v.id("events"), term: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { eventId, term, paginationOpts }) => {
    await requireEventWithMembership(ctx, eventId);
    assertTablePageSize(paginationOpts);
    const search = searchableTerm(term);

    if (!search) return emptyPage<Doc<"waitlistEntries">>();

    return await ctx.db
      .query("waitlistEntries")
      .withSearchIndex("search_text", (q) => q.search("searchText", search).eq("eventId", eventId))
      .paginate(paginationOpts);
  },
});

function entriesSortedBy(ctx: QueryCtx, eventId: Id<"events">, sort: WaitlistSort) {
  const entries = paginator(ctx.db, schema).query("waitlistEntries");

  switch (sort) {
    case "name":
      return entries.withIndex("by_event_and_name_sort_key", (q) => q.eq("eventId", eventId));
    case "email":
      return entries.withIndex("by_event_and_email", (q) => q.eq("eventId", eventId));
    case "joined":
      return entries.withIndex("by_event", (q) => q.eq("eventId", eventId));
    default:
      return casesHandled(sort);
  }
}

/** Paginate an Event's Waitlist Entries in ascending join order for export, bounded by the export page limit. */
export const exportPage = memberQuery({
  permission: "waitlist:manage",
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

/** Fetch selected Waitlist Entries belonging to an Event for export, skipping deleted IDs. */
export const exportByIds = memberQuery({
  permission: "waitlist:manage",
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

/** Import a bounded batch of Waitlist Entry rows for an Event, returning created entries, per-row failures, and queued opening email count. */
export const importBatch = bulkMemberMutation({
  permission: "waitlist:manage",
  audit: { action: "Imported waitlist entries", table: "waitlistEntries" },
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
    const candidates: typeof rows = [];

    for (const row of rows) {
      const rejectRow = (reason: string) => {
        failed.push({ rowNumber: row.rowNumber, email: row.email.trim().toLowerCase(), reason });
      };

      const parsedPerson = personSchema.safeParse({ name: row.name, email: row.email });

      if (!parsedPerson.success) {
        rejectRow(firstZodIssueMessage(parsedPerson.error, "Could not import waitlist entry"));
        continue;
      }

      const person = parsedPerson.data;

      if (seenEmails.has(person.email)) {
        rejectRow("Duplicate email in CSV");
        continue;
      }

      seenEmails.add(person.email);
      candidates.push({ rowNumber: row.rowNumber, ...person });
    }

    const now = Date.now();
    let imported = 0;
    const created: { rowNumber: number; waitlistEntryId: Id<"waitlistEntries"> }[] = [];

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

      const waitlistEntryId = await ctx.db.insert("waitlistEntries", {
        eventId,
        name: candidate.name,
        email: candidate.email,
        ...personIndexFields(candidate.name, candidate.email),
        updatedAt: now,
      });

      imported += 1;
      created.push({ rowNumber: candidate.rowNumber, waitlistEntryId });
    }

    let queued = new Set<Id<"waitlistEntries">>();

    if (imported > 0) {
      await addRegistrationCounts(ctx, event._id, { waitlistCount: imported });

      queued = await queueEntryEmails(
        ctx,
        event,
        created.map((row) => row.waitlistEntryId),
        "registration-opened",
      );
      await scheduleEventNotification(ctx, {
        orgId: event.orgId,
        kind: "waitlist.imported",
        event,
        count: imported,
        url: eventDashboardUrl(event._id, "waitlist"),
      });
    }

    return {
      imported,
      failed,
      created: created.map(({ rowNumber, waitlistEntryId }) => ({
        rowNumber,
        waitlistEntryId,
        notificationStatus: queued.has(waitlistEntryId) ? ("queued" as const) : ("idle" as const),
      })),
      emailsQueued: queued.size,
    };
  },
});

/** Update a Waitlist Entry's name or email, resetting notification state and re-queueing an opening email when the email changes on an eligible Event. */
export const update = zMemberMutation({
  permission: "waitlist:manage",
  audit: { action: "Edited waitlist entry", table: "waitlistEntries" },
  args: updateWaitlistEntryArgs,
  handler: async (ctx, { entryId, ...person }) => {
    const { entry, event } = await requireOrganiserForEntry(ctx, entryId);
    const name = person.name ?? entry.name;
    const email = person.email ?? entry.email;

    await ensureEmailAvailable(ctx, entry.eventId, email, entryId);
    const now = Date.now();
    const emailChanged = email !== entry.email;

    await ctx.db.patch("waitlistEntries", entryId, {
      name,
      email,
      ...personIndexFields(name, email),
      updatedAt: now,
    });

    let emailsQueued = 0;

    if (emailChanged) {
      await applyWaitlistNotificationEvent(ctx, entry, { type: "email-changed", at: now });
      emailsQueued = (await queueEntryEmails(ctx, event, [entryId], "registration-opened")).size;
    }

    const updated = await ctx.db.get("waitlistEntries", entryId);

    return { emailsQueued, entry: updated ? waitlistEntrySnapshot(updated) : null };
  },
});

/** Delete a Waitlist Entry, decrement the Event's waitlist count, and schedule a deletion Notification. */
export const remove = memberMutation({
  permission: "waitlist:manage",
  audit: { action: "Removed waitlist entry", table: "waitlistEntries" },
  args: { entryId: v.id("waitlistEntries") },
  handler: async (ctx, { entryId }) => {
    const { entry, event } = await requireOrganiserForEntry(ctx, entryId);
    await ctx.db.delete("waitlistEntries", entryId);

    await addRegistrationCounts(ctx, event._id, { waitlistCount: -1 });
    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "waitlist.entry_deleted",
      event,
      person: entry.name,
      url: eventDashboardUrl(event._id, "waitlist"),
    });
  },
});

/** Delete a bounded batch of Waitlist Entries belonging to one Event, decrement the waitlist count, and schedule a deletion Notification. */
export const removeMany = bulkMemberMutation({
  permission: "waitlist:manage",
  audit: { action: "Removed waitlist entries", table: "waitlistEntries" },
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

    const [firstEntry] = entries;

    if (!firstEntry) return;

    const event = await requireEventWithMembership(ctx, firstEntry.eventId);

    for (const entry of entries) {
      if (entry.eventId !== event._id) {
        throw new ConvexError("Waitlist entries must belong to the same event");
      }

      await ctx.db.delete("waitlistEntries", entry._id);
    }

    await addRegistrationCounts(ctx, event._id, { waitlistCount: -entries.length });
    await scheduleEventNotification(ctx, {
      orgId: event.orgId,
      kind: "waitlist.entry_deleted",
      event,
      person: entries.length === 1 ? firstEntry.name : undefined,
      count: entries.length,
      url: eventDashboardUrl(event._id, "waitlist"),
    });
  },
});

/**
 * Schedule one follow-up for the Waitlist Entries an opening has not reached because they were told less than `WAITLIST_EMAIL_INTERVAL_MS` ago, due when the first of them can be told again.
 *
 * Does nothing while an earlier follow-up is due: it runs no later than this one would, and schedules the next itself.
 */
async function scheduleFollowUp(
  ctx: MutationCtx,
  opening: Doc<"waitlistOpenings">,
  reason: WaitlistEmailReason,
  now: number,
) {
  if (opening.followUpAt !== undefined && opening.followUpAt > now) return;

  const next = await ctx.db
    .query("waitlistEntries")
    .withIndex("by_event_and_pending_notification", (q) =>
      q
        .eq("eventId", opening.eventId)
        .eq("notificationQueuedAt", undefined)
        .gt("notifiedAt", now - WAITLIST_EMAIL_INTERVAL_MS)
        .lt("notifiedAt", opening.openedAt),
    )
    .first();

  if (next?.notifiedAt === undefined) return;

  const followUpAt = Math.max(
    next.notifiedAt + WAITLIST_EMAIL_INTERVAL_MS,
    now + MIN_FOLLOW_UP_DELAY_MS,
  );

  const followUpJobId = await ctx.scheduler.runAt(
    followUpAt,
    internal.waitlist.queueNotificationBatch,
    {
      eventId: opening.eventId,
      reason,
      toldAfter: now - WAITLIST_EMAIL_INTERVAL_MS,
      forOpenedAt: opening.openedAt,
    },
  );

  await ctx.db.patch("waitlistOpenings", opening._id, { followUpAt, followUpJobId });
}

/**
 * Queue the next batch of Waitlist Entries for opening emails when the Event is Open and not Full: those not told since it last opened, nor within `WAITLIST_EMAIL_INTERVAL_MS`.
 *
 * Batches run one after another: `sendWaitlistOpenBatch` starts the next one from `cursor` when it finishes, so a long Waitlist holds one scheduled job at a time and verification codes and ticket emails are not stuck behind it. One sweep visits each entry at most once, and schedules a follow-up for people still inside their hour once it reaches the end. An entry whose email fails is pending again, but waits for the next sweep.
 */
export const queueNotificationBatch = internalMutation({
  args: {
    eventId: v.id("events"),
    reason: waitlistEmailReason,
    cursor: v.optional(v.string()),
    toldAfter: v.optional(v.number()),
    forOpenedAt: v.optional(v.number()),
  },
  handler: async (ctx, { eventId, reason, cursor, toldAfter, forOpenedAt }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event || !canEmailWaitlist(await withRegistrationCounts(ctx, event))) return;

    const now = Date.now();
    const opening = await readWaitlistOpening(ctx, eventId);

    if (forOpenedAt !== undefined && opening?.openedAt !== forOpenedAt) return;

    const effectiveReason = opening?.reason ?? reason;
    const batchForOpenedAt = forOpenedAt ?? opening?.openedAt;

    const pending = await waitlistEntriesToldBy(
      ctx,
      eventId,
      Math.min(now - WAITLIST_EMAIL_INTERVAL_MS, opening ? opening.openedAt - 1 : now),
      toldAfter,
    ).paginate({ numItems: NOTIFICATION_BATCH_LIMIT, cursor: cursor ?? null });

    const batch: NotificationBatch = {
      eventId,
      reason: effectiveReason,
      entryIds: [],
      notificationQueuedAt: now,
      attempt: 1,
      nextCursor: pending.isDone ? null : pending.continueCursor,
      ...(toldAfter === undefined ? null : { toldAfter }),
      ...(batchForOpenedAt === undefined ? null : { forOpenedAt: batchForOpenedAt }),
    };

    for (const entry of pending.page) {
      const transition = await applyWaitlistNotificationEvent(ctx, entry, {
        type: "notification-queued",
        at: now,
      });

      if (transition.outcome === "applied") batch.entryIds.push(entry._id);
    }

    if (pending.isDone && opening) {
      await scheduleFollowUp(ctx, opening, effectiveReason, now);
    }

    if (batch.entryIds.length > 0) await startNotificationBatch(ctx, batch);
    else await continueNotificationSweep(ctx, batch);
  },
});

/**
 * End a batch that `sendWaitlistOpenBatch` got through: start the sweep's next batch, or release the entries it did not email because the Event closed or filled.
 *
 * Does nothing once `resumeNotificationBatch` has taken the batch over, so only one of them continues the sweep.
 */
export const finishNotificationBatch = internalMutation({
  args: notificationBatchSend.fields,
  handler: async (ctx, { resumeJobId, ...batch }) => {
    const resumeJob = await ctx.db.system.get("_scheduled_functions", resumeJobId);

    if (resumeJob?.state.kind !== "pending") return;

    await ctx.scheduler.cancel(resumeJobId);

    const unsent = await unsentBatchEntries(ctx, batch);

    if (unsent.length > 0) {
      const event = await ctx.db.get("events", batch.eventId);

      return await releaseNotificationBatch(ctx, batch, unsent, event);
    }

    await continueNotificationSweep(ctx, batch);
  },
});

/**
 * Take over a batch whose action never finished it: try its unsent entries again, or mark them failed after `NOTIFICATION_BATCH_ATTEMPTS` tries and go on with the sweep. If the Event has closed or filled, release them instead.
 *
 * Trying again cannot email anyone twice, even if the first action is still running: a hand-off only takes a queued entry, and moves it on in the same transaction.
 */
export const resumeNotificationBatch = internalMutation({
  args: notificationBatch.fields,
  handler: async (ctx, batch) => {
    const [unsent, event] = await Promise.all([
      unsentBatchEntries(ctx, batch),
      ctx.db.get("events", batch.eventId),
    ]);

    if (!event || !canEmailWaitlist(await withRegistrationCounts(ctx, event))) {
      return await releaseNotificationBatch(ctx, batch, unsent, event);
    }

    if (unsent.length > 0 && batch.attempt < NOTIFICATION_BATCH_ATTEMPTS) {
      await startNotificationBatch(ctx, {
        ...batch,
        entryIds: unsent.map((entry) => entry._id),
        attempt: batch.attempt + 1,
      });

      return;
    }

    if (unsent.length > 0) {
      writeLog(
        "error",
        "Waitlist open emails were not sent after several tries. The entries are marked failed on the event's waitlist page.",
        { eventId: batch.eventId, emailsNotSent: unsent.length },
      );
    }

    const now = Date.now();

    for (const entry of unsent) {
      await applyWaitlistNotificationEvent(ctx, entry, {
        type: "send-failed",
        at: now,
        queuedAt: batch.notificationQueuedAt,
        failure: { reason: "email-not-queued" },
      });
    }

    await continueNotificationSweep(ctx, batch);
  },
});

/** A rendered Waitlist opening email for one queued entry. */
const renderedWaitlistEmail = v.object({
  entryId: v.id("waitlistEntries"),
  email: v.string(),
  recipientName: v.string(),
  replyTo: v.union(v.string(), v.null()),
  subject: v.string(),
  html: v.string(),
});

/** Hand off one rendered email for an entry still queued with `notificationQueuedAt`, moving the entry to `notified` or `failed`. */
async function handOffWaitlistEmail(
  ctx: MutationCtx,
  rendered: Infer<typeof renderedWaitlistEmail>,
  notificationQueuedAt: number,
): Promise<void> {
  const entry = await ctx.db.get("waitlistEntries", rendered.entryId);

  if (!entry || entry.email !== rendered.email) return;

  const state = deriveWaitlistNotificationState(entry);

  if (!isQueuedWith(state, notificationQueuedAt)) return;

  const sent = await sendEmail(ctx, {
    to: rendered.email,
    toName: rendered.recipientName,
    replyTo: rendered.replyTo,
    subject: rendered.subject,
    html: rendered.html,
    seed: {
      purpose: "waitlist-open",
      entryId: entry._id,
      notificationQueuedAt,
    },
  });

  if (Result.isFailure(sent)) {
    writeLog("error", "Waitlist open email could not be queued", {
      entryId: entry._id,
      operation: sent.failure.operation,
      reason: sent.failure.reason,
    });

    const failure = Match.valueTags(sent.failure, {
      EmailConfigError: (): WaitlistNotificationFailure => ({ reason: "email-not-configured" }),
      ResendProviderRejectedError: (): WaitlistNotificationFailure => ({
        reason: "email-not-queued",
      }),
    });

    await applyWaitlistNotificationEvent(ctx, entry, {
      type: "send-failed",
      at: Date.now(),
      queuedAt: notificationQueuedAt,
      failure,
    });

    return;
  }

  if ("suppressed" in sent.success) {
    await applyWaitlistNotificationEvent(ctx, entry, {
      type: "send-failed",
      at: Date.now(),
      queuedAt: notificationQueuedAt,
      failure: { reason: emailSuppressionFailureReason(sent.success.suppressed) },
    });

    return;
  }

  await applyWaitlistNotificationEvent(ctx, entry, {
    type: "email-handed-off",
    at: Date.now(),
    queuedAt: notificationQueuedAt,
  });
}

/**
 * Hand off rendered Waitlist opening emails in one transaction, if the Event is still Open.
 *
 * `waitlistOpenBatchData` checks that the Event is not Full just before the emails render. Checking again here would read the Registration counts, so every Registration during a send would conflict with it.
 *
 * An entry that was removed, changed or already emailed since it was queued is skipped, so a repeated call emails nobody twice. An email that cannot be queued fails only its own entry.
 *
 * @returns `stopped` when the Event has closed, so the rest of the batch must not be sent.
 */
export const queueWaitlistOpenEmails = internalMutation({
  args: {
    eventId: v.id("events"),
    notificationQueuedAt: v.number(),
    emails: v.array(renderedWaitlistEmail),
  },
  handler: async (ctx, { eventId, notificationQueuedAt, emails }) => {
    const event = await ctx.db.get("events", eventId);

    if (!event || event.deletingAt !== undefined || !isOpenStatus(event.status)) {
      return { stopped: true };
    }

    for (const email of emails) {
      try {
        await handOffWaitlistEmail(ctx, email, notificationQueuedAt);
      } catch (cause) {
        writeLog("error", "Waitlist open email could not be queued", {
          entryId: email.entryId,
          ...errorLogFields(cause),
        });
        await failQueuedNotification(ctx, email.entryId, notificationQueuedAt, {
          reason: "email-not-queued",
        });
      }
    }

    return { stopped: false };
  },
});

/** Record a Waitlist opening email failure on an entry if its queued timestamp still matches. */
async function failQueuedNotification(
  ctx: MutationCtx,
  entryId: Id<"waitlistEntries">,
  queuedAt: number,
  failure: WaitlistNotificationFailure,
): Promise<void> {
  const entry = await ctx.db.get("waitlistEntries", entryId);

  if (!entry) return;

  await applyWaitlistNotificationEvent(ctx, entry, {
    type: "send-failed",
    at: Date.now(),
    queuedAt,
    failure,
  });
}

/** Record the same opening email failure on several Waitlist Entries, skipping any whose queued timestamp no longer matches. */
export const markNotificationsFailed = internalMutation({
  args: {
    entryIds: v.array(v.id("waitlistEntries")),
    notificationQueuedAt: v.number(),
    failure: waitlistNotificationFailureValidator,
  },
  handler: async (ctx, { entryIds, notificationQueuedAt, failure }) => {
    for (const entryId of entryIds) {
      await failQueuedNotification(ctx, entryId, notificationQueuedAt, failure);
    }
  },
});

import { internal } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import { z } from "zod";
import type { MemberContext } from "@/convex/lib/auth";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import {
  AUDIT_OPERATION_LIFETIME_MS,
  auditActor,
  isAuditRecordId,
  openAuditOperation,
  requireOpenAuditOperation,
} from "@/convex/lib/auditLog";
import { csvExportMutation, memberMutation, memberQuery } from "@/convex/lib/functions";
import { emptyPage, searchableTerm } from "@/convex/lib/tablePages";
import { auditFilterKind, auditFilterOption } from "@/shared/audit-log";
import type { QueryCtx } from "@/convex/_generated/server";

const filters = v.object({
  actor: v.optional(v.string()),
  action: v.optional(v.string()),
  event: v.optional(v.string()),
  term: v.optional(v.string()),
  from: v.optional(v.number()),
  until: v.optional(v.number()),
  order: v.union(v.literal("asc"), v.literal("desc")),
});

type AuditCriteria = Omit<Infer<typeof filters>, "actor" | "event"> & {
  actor?: Id<"users">;
  event?: Id<"events">;
};

const pageArgs = { filters, paginationOpts: paginationOptsValidator };

function auditLogByTime(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  { actor, action, event, from = 0, until = Number.MAX_VALUE }: AuditCriteria,
) {
  const entries = ctx.db.query("auditLog");

  if (event) {
    return entries.withIndex("by_event_id_and_org", (q) =>
      q
        .eq("eventId", event)
        .eq("orgId", orgId)
        .gte("_creationTime", from)
        .lt("_creationTime", until),
    );
  }

  if (actor) {
    return entries.withIndex("by_actor_id_and_org", (q) =>
      q
        .eq("actorId", actor)
        .eq("orgId", orgId)
        .gte("_creationTime", from)
        .lt("_creationTime", until),
    );
  }

  if (action) {
    return entries.withIndex("by_action_and_org", (q) =>
      q
        .eq("action", action)
        .eq("orgId", orgId)
        .gte("_creationTime", from)
        .lt("_creationTime", until),
    );
  }

  return entries.withIndex("by_org", (q) =>
    q.eq("orgId", orgId).gte("_creationTime", from).lt("_creationTime", until),
  );
}

function auditLogPage(
  ctx: QueryCtx,
  orgId: Doc<"organizations">["_id"],
  { actor, action, event, term, from, until, order }: AuditCriteria,
  snapshotAt?: number,
) {
  const search = term ? searchableTerm(term.slice(0, 256)) : null;

  if (search && from === undefined && until === undefined) {
    const query = ctx.db.query("auditLog").withSearchIndex("search_text", (q) => {
      let index = q.search("searchText", search).eq("orgId", orgId);

      if (actor) index = index.eq("actorId", actor);

      if (action) index = index.eq("action", action);

      if (event) index = index.eq("eventId", event);

      return index;
    });

    return snapshotAt === undefined
      ? query
      : query.filter((q) => q.lt(q.field("_creationTime"), snapshotAt));
  }

  return auditLogByTime(ctx, orgId, {
    actor,
    action,
    event,
    from,
    until,
    order,
  })
    .order(order)
    .filter((q) =>
      q.and(
        actor ? q.eq(q.field("actorId"), actor) : true,
        action ? q.eq(q.field("action"), action) : true,
        event ? q.eq(q.field("eventId"), event) : true,
        snapshotAt === undefined ? true : q.lt(q.field("_creationTime"), snapshotAt),
      ),
    );
}

async function entriesForRecord(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  recordId: string,
  criteria: AuditCriteria,
  paginationOpts: Infer<typeof paginationOptsValidator>,
  snapshotAt?: number,
) {
  const hits = await ctx.db
    .query("auditLogRecordLinks")
    .withIndex("by_org_and_record_id_and_entry_time", (q) =>
      q
        .eq("orgId", orgId)
        .eq("recordId", recordId)
        .gte("entryTime", criteria.from ?? 0)
        .lt("entryTime", criteria.until ?? Number.MAX_VALUE),
    )
    .order(criteria.order)
    .filter((q) => (snapshotAt === undefined ? true : q.lt(q.field("_creationTime"), snapshotAt)))
    .paginate(paginationOpts);

  const entries = await Promise.all(
    hits.page.map(({ entryId }) => ctx.db.get("auditLog", entryId)),
  );

  const page = entries.filter(
    (entry): entry is Doc<"auditLog"> =>
      entry !== null &&
      (!criteria.actor || criteria.actor === entry.actorId) &&
      (!criteria.action || criteria.action === entry.action) &&
      (!criteria.event || criteria.event === entry.eventId) &&
      entry._creationTime >= (criteria.from ?? 0) &&
      entry._creationTime < (criteria.until ?? Number.MAX_VALUE),
  );

  return { ...hits, page };
}

type AuditPageArgs = {
  filters: Infer<typeof filters>;
  paginationOpts: Infer<typeof paginationOptsValidator>;
};

async function readAuditPage(
  ctx: QueryCtx & MemberContext,
  args: AuditPageArgs,
  snapshotAt?: number,
) {
  if (args.paginationOpts.numItems > 500) throw new ConvexError("Page size is too large");

  const paginationOpts = {
    ...args.paginationOpts,
    maximumRowsRead: 1000,
    maximumBytesRead: 2_000_000,
  };

  const actor = args.filters.actor ? ctx.db.normalizeId("users", args.filters.actor) : null;
  const event = args.filters.event ? ctx.db.normalizeId("events", args.filters.event) : null;

  if ((args.filters.actor && !actor) || (args.filters.event && !event)) {
    return emptyPage<Doc<"auditLog">>();
  }

  const criteria = { ...args.filters, actor: actor ?? undefined, event: event ?? undefined };
  const from = criteria.from ?? 0;

  if (
    (criteria.until !== undefined && from >= criteria.until) ||
    (snapshotAt !== undefined && from >= snapshotAt)
  ) {
    return emptyPage<Doc<"auditLog">>();
  }

  const recordId = args.filters.term?.trim();

  if (recordId && isAuditRecordId(ctx, recordId)) {
    return await entriesForRecord(ctx, ctx.org._id, recordId, criteria, paginationOpts, snapshotAt);
  }

  const result = await auditLogPage(ctx, ctx.org._id, criteria, snapshotAt).paginate(
    paginationOpts,
  );

  const search = searchableTerm(criteria.term?.slice(0, 256) ?? "");

  if (!search) return result;

  const words = search.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

  return {
    ...result,
    page: result.page.filter(({ searchText }) => {
      const indexed = searchText.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

      return words.every((word) => indexed.some((token) => token.startsWith(word)));
    }),
  };
}

const auditPageResult = paginationResultValidator(schema.doc("auditLog"));

export const listPage = memberQuery({
  args: pageArgs,
  returns: auditPageResult,
  permission: "audit-log:read",
  handler: async (ctx, args) => await readAuditPage(ctx, args),
});

const auditExportCursor = z.object({ snapshotAt: z.number(), cursor: z.string() });

export const beginOperation = memberMutation({
  permission: "org:read",
  audit: false,
  args: { batches: v.optional(v.number()) },
  returns: v.id("auditLogOperations"),
  handler: async (ctx, { batches }) => {
    if (batches !== undefined && (!Number.isSafeInteger(batches) || batches < 1)) {
      throw new ConvexError("Audit operation needs a positive batch count");
    }

    return await openAuditOperation(ctx, auditActor(ctx), batches);
  },
});

export const finishOperation = memberMutation({
  permission: "org:read",
  audit: false,
  args: { operationId: v.id("auditLogOperations") },
  returns: v.null(),
  handler: async (ctx, { operationId }) => {
    const operation = await ctx.db.get("auditLogOperations", operationId);

    if (!operation) return null;
    await requireOpenAuditOperation(ctx, operationId, auditActor(ctx));
    await ctx.db.delete("auditLogOperations", operationId);

    return null;
  },
});

const AUDIT_SWEEP_BATCH = 100;

export const sweepExpiredOperations = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const operations = await ctx.db
      .query("auditLogOperations")
      .withIndex("by_creation_time", (q) =>
        q.lt("_creationTime", Date.now() - AUDIT_OPERATION_LIFETIME_MS),
      )
      .take(AUDIT_SWEEP_BATCH);

    await Promise.all(operations.map(({ _id }) => ctx.db.delete("auditLogOperations", _id)));

    if (operations.length === AUDIT_SWEEP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.auditLog.sweepExpiredOperations, {});
    }

    return null;
  },
});

export const exportPage = csvExportMutation({
  args: pageArgs,
  returns: auditPageResult.extend({ snapshotAt: v.number() }),
  permission: "audit-log:read",
  exportLabel: "audit log",
  handler: async (ctx, args) => {
    const { cursor } = args.paginationOpts;

    if (!ctx.exportId) throw new ConvexError("Audit export requires an operation");

    const operation = await requireOpenAuditOperation(ctx, ctx.exportId, auditActor(ctx));
    const exportCursor = cursor ? auditExportCursor.parse(JSON.parse(cursor)) : null;
    const snapshotAt = operation._creationTime;

    if (exportCursor && exportCursor.snapshotAt !== snapshotAt) {
      throw new ConvexError("Audit export cursor does not match this operation");
    }

    const page = await readAuditPage(
      ctx,
      {
        ...args,
        paginationOpts: { ...args.paginationOpts, cursor: exportCursor?.cursor ?? null },
      },
      snapshotAt,
    );

    return {
      ...page,
      snapshotAt,
      continueCursor: JSON.stringify({
        snapshotAt,
        cursor: page.continueCursor,
      }),
    };
  },
});

export const filterOptions = memberQuery({
  permission: "audit-log:read",
  args: { kind: auditFilterKind, term: v.string() },
  returns: v.array(auditFilterOption),
  handler: async (ctx, { kind, term }) => {
    const orgId = ctx.org._id;
    const search = searchableTerm(term.slice(0, 128));

    const rows = search
      ? await ctx.db
          .query("auditLogFilterValues")
          .withSearchIndex("search_label", (q) =>
            q.search("label", search).eq("orgId", orgId).eq("kind", kind),
          )
          .take(25)
      : await ctx.db
          .query("auditLogFilterValues")
          .withIndex("by_org_and_kind_and_value_and_label", (q) =>
            q.eq("orgId", orgId).eq("kind", kind),
          )
          .take(25);

    return rows.map(({ value, label }) => ({ value, label }));
  },
});

export const listTargets = memberQuery({
  permission: "audit-log:read",
  args: {
    entryId: v.id("auditLog"),
    paginationOpts: paginationOptsValidator,
    snapshotAt: v.optional(v.number()),
  },
  returns: paginationResultValidator(schema.doc("auditLogTargets")),
  handler: async (ctx, { entryId, paginationOpts, snapshotAt }) => {
    const entry = await ctx.db.get("auditLog", entryId);

    if (entry?.orgId !== ctx.org._id) throw new ConvexError("Audit log entry not found");

    if (paginationOpts.numItems > 500) throw new ConvexError("Page size is too large");

    const rows = await ctx.db
      .query("auditLogTargets")
      .withIndex("by_entry", (q) =>
        q.eq("entryId", entryId).lt("_creationTime", snapshotAt ?? Number.MAX_VALUE),
      )
      .paginate({ ...paginationOpts, maximumBytesRead: 2_000_000 });

    return rows;
  },
});

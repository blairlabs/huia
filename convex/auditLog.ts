import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import schema from "@/convex/schema";
import { appendAuditEntry, auditActor, isAuditRecordId } from "@/convex/lib/auditLog";
import { memberMutation, memberQuery } from "@/convex/lib/functions";
import { requireEventWithMembership } from "@/convex/lib/events";
import { emptyPage, searchableTerm } from "@/convex/lib/tablePages";
import { auditFilterKind, auditFilterOption } from "@/shared/audit-log";
import { auditTargetValidator } from "@/convex/tables/auditLog";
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
) {
  const search = term ? searchableTerm(term.slice(0, 256)) : null;

  if (search) {
    return ctx.db
      .query("auditLog")
      .withSearchIndex("search_text", (q) => {
        let index = q.search("searchText", search).eq("orgId", orgId);

        if (actor) index = index.eq("actorId", actor);

        if (action) index = index.eq("action", action);

        if (event) index = index.eq("eventId", event);

        return index;
      })
      .filter((q) =>
        q.and(
          q.gte(q.field("_creationTime"), from ?? 0),
          q.lt(q.field("_creationTime"), until ?? Number.MAX_VALUE),
        ),
      );
  }

  return auditLogByTime(ctx, orgId, { actor, action, event, from, until, order })
    .order(order)
    .filter((q) =>
      q.and(
        actor ? q.eq(q.field("actorId"), actor) : true,
        action ? q.eq(q.field("action"), action) : true,
        event ? q.eq(q.field("eventId"), event) : true,
      ),
    );
}

async function entriesForRecord(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  recordId: string,
  criteria: AuditCriteria,
  paginationOpts: Infer<typeof paginationOptsValidator>,
) {
  const hits = await ctx.db
    .query("auditLogTargets")
    .withIndex("by_org_and_record_id", (q) => q.eq("orgId", orgId).eq("recordId", recordId))
    .order(criteria.order)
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

export const listPage = memberQuery({
  permission: "audit-log:read",
  args: pageArgs,
  returns: paginationResultValidator(schema.doc("auditLog")),
  handler: async (ctx, args) => {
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
    const recordId = args.filters.term?.trim();

    if (recordId && isAuditRecordId(ctx, recordId)) {
      return await entriesForRecord(ctx, ctx.org._id, recordId, criteria, paginationOpts);
    }

    return await auditLogPage(ctx, ctx.org._id, criteria).paginate(paginationOpts);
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
  args: { entryId: v.id("auditLog"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(auditTargetValidator),
  handler: async (ctx, { entryId, paginationOpts }) => {
    const entry = await ctx.db.get("auditLog", entryId);

    if (entry?.orgId !== ctx.org._id) throw new ConvexError("Audit log entry not found");

    if (paginationOpts.numItems > 500) throw new ConvexError("Page size is too large");

    const rows = await ctx.db
      .query("auditLogTargets")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .paginate({ ...paginationOpts, maximumBytesRead: 2_000_000 });

    return { ...rows, page: rows.page.map(({ target }) => target) };
  },
});

export const recordAuditExport = memberMutation({
  permission: "audit-log:read",
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await appendAuditEntry(ctx, auditActor(ctx), "Exported audit log CSV", []);

    return null;
  },
});

export const recordAccessExport = memberMutation({
  permission: "access:manage",
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await appendAuditEntry(ctx, auditActor(ctx), "Exported access CSV", []);

    return null;
  },
});

export const recordEventExport = memberMutation({
  permission: "org:manage",
  args: {
    eventId: v.id("events"),
    data: v.union(v.literal("Participants"), v.literal("Payments"), v.literal("Waitlist")),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, data }) => {
    await requireEventWithMembership(ctx, eventId);
    await appendAuditEntry(ctx, auditActor(ctx), `Exported ${data.toLowerCase()} CSV`, [], eventId);

    return null;
  },
});

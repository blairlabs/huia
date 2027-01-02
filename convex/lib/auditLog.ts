import { ConvexError, v } from "convex/values";
import type { Infer, Value } from "convex/values";
import type { WithoutSystemFields } from "convex/server";
import { z } from "zod";
import { Triggers } from "convex-helpers/server/triggers";
import type { DataModel, Doc, Id, TableNames } from "@/convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "@/convex/_generated/server";
import type { MemberActionContext } from "@/convex/lib/auth";
import { auditViaValidator } from "@/convex/tables/auditLog";
import type { auditTargetValidator } from "@/convex/tables/auditLog";

import type { auditFilterKind } from "@/shared/audit-log";
import { searchableText } from "@/convex/lib/tablePages";
import { findCheckInSession, isMultiSessionEvent } from "@/shared/check-in-sessions";
import { answerHasValue, isSelectAnswer } from "@/shared/participant-answers";
import { membershipRoleValidator } from "@/shared/permissions";
import { isPhoneAnswer } from "@/shared/phone";
import { cutText } from "@/shared/cut-text";
import { shouldNeverHappen } from "@/shared/defects";

type AuditTarget = Infer<typeof auditTargetValidator>;

type AuditChange = AuditTarget["changes"][number];

type AuditFields = {
  [Table in TableNames]?: Readonly<Partial<Record<keyof Doc<Table>, string>>>;
};

const auditFields = {
  events: {
    name: "Name",
    slug: "URL slug",
    status: "Status",
    isPublic: "Public",
    description: "Description",
    location: "Location",
    latitude: "Latitude",
    longitude: "Longitude",
    startDate: "Start date",
    endDate: "End date",
    startTime: "Start time",
    endTime: "End time",
    deletingAt: "Deletion requested",
    contactEmail: "Contact email",
    ticketPriceCents: "Price in cents",
    capacity: "Capacity",
    allowMultipleRegistrationsPerEmail: "Multiple registrations per email",
    allowlistOnly: "Allowlist only",
    waitlistConfirmationText: "Waitlist confirmation text",
    bannerStorageId: "Image",
    previewToken: "Preview link",
    checkInSessions: "Check-in sessions",
    activeCheckInSessionId: "Active check-in session",
  },
  memberships: { role: "Role", status: "Status" },
  tickets: { checkIns: "Check-in", restriction: "Ticket status" },
  registrations: {
    attendeeName: "Name",
    attendeeEmail: "Email",
    fieldValues: "Participant field answers",
  },
  waitlistEntries: { name: "Name", email: "Email" },
  discountCodes: {
    code: "Code",
    type: "Type",
    value: "Value",
    active: "Active",
    maxUses: "Maximum uses",
    validFrom: "Valid from",
    validUntil: "Valid until",
  },
  participantFields: {
    label: "Label",
    type: "Type",
    filledBy: "Filled by",
    options: "Options",
    required: "Required",
    archivedAt: "Archived",
    order: "Position",
  },
  organizations: {
    name: "Name",
    timeZone: "Time zone",
    country: "Country",
    iconStorageId: "Icon",
    logoStorageId: "Logo",
    accentColor: "Accent colour",
    publicDescription: "Description",
    links: "Links",
    termsUrl: "Terms URL",
    privacyUrl: "Privacy URL",
    refundPolicyUrl: "Refund policy URL",
    allowAiAssistants: "Allow AI assistants",
  },
  allowlists: {
    url: "Endpoint",
    secret: "Signing secret",
    refusalMessage: "Refusal message",
    refusalLinkUrl: "Refusal link",
  },
  notifications: {
    label: "Label",
    connection: "Connection",
    enabledEvents: "Enabled events",
    verification: "Verification",
  },
  emailCampaigns: { subject: "Subject", status: "Status", scheduledFor: "Scheduled for" },
  badgeTemplates: {
    paperSize: "Paper size",
    badge: "Badge size",
    lines: "Text lines",
    lineGapMm: "Line spacing",
    orgLogoHeightMm: "Logo height",
    sponsorLogoHeightMm: "Sponsor logo height",
    showLogo: "Show logo",
    showSponsorLogos: "Show sponsor logos",
    accentEnabled: "Accent",
    accentColorSource: "Accent source",
    accentColorOverride: "Accent colour",
    sponsorLogos: "Sponsor logos",
  },
  users: { name: "Name", profilePictureUrl: "Profile picture" },
} satisfies AuditFields;

type AuditTable = keyof typeof auditFields;

/** Audit configuration for a member mutation naming the audited table(s) and either a fixed action label or active-state labels. */
export type MemberAudit = { table: AuditTable | AuditTable[] } & (
  | { action: string; byActive?: never }
  | { action?: never; byActive: { true: string; false: string } }
);

const privateFields = new Set([
  "previewToken",
  "fieldValues",
  "attendeeEmail",
  "email",
  "contactEmail",
  "secret",
  "connection",
  "verification",
  "url",
  "links",
  "refusalLinkUrl",
  "termsUrl",
  "privacyUrl",
  "refundPolicyUrl",
  "profilePictureUrl",
]);

const simpleAuditValue = z.union([z.string(), z.number(), z.boolean()]);
const stateAuditValue = z.object({ kind: z.string() });

const AUDIT_TEXT_MAX_CHARS = 300;

function auditText(text: string): string {
  return cutText(text, AUDIT_TEXT_MAX_CHARS);
}

const checkInSessionsAuditValue = z.array(
  z.object({ id: z.string(), name: z.string(), deletingAt: z.number().optional() }),
);

const checkInsAuditValue = z.record(z.string(), z.unknown());

type AuditSessionSummary = { id: string; name: string };

function liveAuditSessions(value: Value | undefined): AuditSessionSummary[] | undefined {
  const parsed = checkInSessionsAuditValue.safeParse(value);

  if (!parsed.success) return undefined;

  return parsed.data
    .filter((session) => session.deletingAt === undefined)
    .map(({ id, name }) => ({ id, name }));
}

function summarizeSessionSlice(
  sessions: readonly AuditSessionSummary[],
  startIndex: number,
): string {
  const joined = sessions
    .slice(startIndex)
    .map((session) => session.name)
    .join(", ");

  return auditText(startIndex > 0 ? `… ${joined}` : joined);
}

function diffCheckInSessionsAudit(
  beforeValue: Value | undefined,
  afterValue: Value | undefined,
): { before?: string; after?: string } | null {
  const before = liveAuditSessions(beforeValue);
  const after = liveAuditSessions(afterValue);

  if (!before && !after) return null;

  if (!before) return { after: summarizeSessionSlice(after ?? [], 0) };

  if (!after) return { before: summarizeSessionSlice(before, 0) };

  const unchanged =
    before.length === after.length &&
    before.every((session, index) => {
      const candidate = after[index];

      return (
        candidate !== undefined && candidate.id === session.id && candidate.name === session.name
      );
    });

  if (unchanged) return null;

  const fullBefore = before.map((session) => session.name).join(", ");
  const fullAfter = after.map((session) => session.name).join(", ");

  if (fullBefore.length <= AUDIT_TEXT_MAX_CHARS && fullAfter.length <= AUDIT_TEXT_MAX_CHARS) {
    return { before: fullBefore, after: fullAfter };
  }

  const beforeById = new Map(before.map((session) => [session.id, session.name]));
  const afterById = new Map(after.map((session) => [session.id, session.name]));

  const added = after.filter((session) => !beforeById.has(session.id));

  if (added.length > 0 && before.length < after.length) {
    return {
      before: `${before.length} sessions`,
      after: auditText(`Added ${added.map((session) => session.name).join(", ")}`),
    };
  }

  const removed = before.filter((session) => !afterById.has(session.id));

  if (removed.length > 0 && after.length < before.length) {
    return {
      before: auditText(`Removed ${removed.map((session) => session.name).join(", ")}`),
      after: `${after.length} sessions`,
    };
  }

  const renamed = before
    .map((session) => ({ before: session.name, after: afterById.get(session.id) }))
    .filter(
      (entry): entry is { before: string; after: string } =>
        entry.after !== undefined && entry.after !== entry.before,
    );

  if (renamed.length > 0) {
    return {
      before: auditText(renamed.map((entry) => entry.before).join(", ")),
      after: auditText(renamed.map((entry) => entry.after).join(", ")),
    };
  }

  const firstDiff = Math.max(
    0,
    before.findIndex((session, index) => after[index]?.id !== session.id),
  );

  return {
    before: summarizeSessionSlice(before, firstDiff),
    after: summarizeSessionSlice(after, firstDiff),
  };
}

function formatActiveSessionAudit(
  sessionIdValue: Value | undefined,
  sessionsValue: Value | undefined,
): string | undefined {
  const parsedId = z.string().safeParse(sessionIdValue);

  if (!parsedId.success) return undefined;

  const sessionId = parsedId.data;
  const parsed = checkInSessionsAuditValue.safeParse(sessionsValue);

  if (!parsed.success) return auditText(sessionId);

  return auditText(findCheckInSession(parsed.data, sessionId)?.name ?? sessionId);
}

type ParticipantAnswers = Doc<"registrations">["fieldValues"];

function participantAnswerAuditKey(value: ParticipantAnswers[string]["value"] | undefined) {
  if (value === true || value === false) return String(value);

  if (!answerHasValue(value)) return null;

  if (isSelectAnswer(value)) return value.optionId;

  if (isPhoneAnswer(value)) return value.e164;

  return JSON.stringify(value);
}

function diffParticipantAnswersAudit(
  before: ParticipantAnswers,
  after: ParticipantAnswers,
): AuditChange[] {
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .map((fieldId) => ({
      fieldId,
      label: (after[fieldId] ?? before[fieldId])?.labelSnapshot ?? fieldId,
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label) || a.fieldId.localeCompare(b.fieldId));

  const usedNames = new Set<string>();
  const changes: AuditChange[] = [];

  for (const { fieldId, label } of fields) {
    let field = `Answer: ${label}`;

    for (let occurrence = 2; usedNames.has(field); occurrence += 1) {
      field = `Answer: ${label} (${occurrence})`;
    }

    usedNames.add(field);

    const beforeKey = participantAnswerAuditKey(before[fieldId]?.value);
    const afterKey = participantAnswerAuditKey(after[fieldId]?.value);

    if (beforeKey === afterKey) continue;

    if (beforeKey === null) changes.push({ field, after: "Set" });
    else if (afterKey === null) changes.push({ field, before: "Set" });
    else changes.push({ field, before: "Set", after: "Changed" });
  }

  return changes;
}

function ticketCheckInSessionKeys(value: Value | undefined): Set<string> {
  const parsed = checkInsAuditValue.safeParse(value);

  return parsed.success ? new Set(Object.keys(parsed.data)) : new Set();
}

function auditValue(
  field: string,
  value: Value | undefined,
  docFields?: ReadonlyMap<string, Value | undefined>,
): string | undefined {
  if (value === undefined || (field === "fieldValues" && JSON.stringify(value) === "{}"))
    return undefined;

  if (privateFields.has(field) || field.endsWith("StorageId")) return "Set";

  if (field === "activeCheckInSessionId") {
    return formatActiveSessionAudit(value, docFields?.get("checkInSessions"));
  }

  const simple = simpleAuditValue.safeParse(value);

  if (simple.success) return auditText(String(simple.data));

  if (field === "restriction") {
    return stateAuditValue.safeParse(value).data?.kind ?? "Set";
  }

  return "Set";
}

function auditDocumentFields(doc: Record<string, Value | undefined> | null) {
  return new Map(Object.entries(doc ?? {}));
}

/** Convex validator for the denormalised actor snapshot stored on audit log entries. */
export const auditActorValidator = v.object({
  orgId: v.id("organizations"),
  actorId: v.id("users"),
  actorName: v.string(),
  actorAvatarUrl: v.optional(v.string()),
  actorRole: membershipRoleValidator,
  via: v.optional(auditViaValidator),
});

/** Builds an audit actor snapshot from a member context, falling back to the user's email when `name` is blank. */
export function auditActor(member: Pick<MemberActionContext, "org" | "user" | "role" | "via">) {
  return {
    orgId: member.org._id,
    actorId: member.user._id,
    actorName: member.user.name || member.user.email,
    actorAvatarUrl: member.user.profilePictureUrl,
    actorRole: member.role,
    via: member.via,
  };
}

async function rememberAuditFilter(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  kind: Infer<typeof auditFilterKind>,
  value: string,
  name: string,
) {
  const label = searchableText(name);

  const existing = await ctx.db
    .query("auditLogFilterValues")
    .withIndex("by_org_and_kind_and_value_and_label", (q) =>
      q.eq("orgId", orgId).eq("kind", kind).eq("value", value).eq("label", label),
    )
    .unique();

  if (!existing) await ctx.db.insert("auditLogFilterValues", { orgId, kind, value, label });
}

/** Maximum age in milliseconds during which a multi-batch audit operation remains open. */
export const AUDIT_OPERATION_LIFETIME_MS = 24 * 60 * 60_000;

/** Opens a multi-batch audit operation bound to an actor and expected batch count so chunked mutations share one audit entry. */
export async function openAuditOperation(
  ctx: MutationCtx,
  actor: Pick<Infer<typeof auditActorValidator>, "orgId" | "actorId" | "actorRole">,
  remainingBatches: number,
) {
  return await ctx.db.insert("auditLogOperations", {
    orgId: actor.orgId,
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    remainingBatches,
  });
}

/** Loads an audit operation and verifies it matches the Organisation, actor, and role and has not expired. */
export async function requireOpenAuditOperation(
  ctx: QueryCtx,
  operationId: Id<"auditLogOperations">,
  actor: Pick<Infer<typeof auditActorValidator>, "orgId" | "actorId" | "actorRole">,
) {
  const operation = await ctx.db.get("auditLogOperations", operationId);

  if (
    operation?.orgId !== actor.orgId ||
    operation.actorId !== actor.actorId ||
    operation.actorRole !== actor.actorRole ||
    operation._creationTime < Date.now() - AUDIT_OPERATION_LIFETIME_MS
  ) {
    throw new ConvexError("Audit operation is unavailable. Start the action again.");
  }

  return operation;
}

/** Decrements `remainingBatches` on an open audit operation, deleting the operation once the final batch finishes. */
export async function completeAuditBatch(
  ctx: MutationCtx,
  operationId: Id<"auditLogOperations"> | undefined,
  actor: Infer<typeof auditActorValidator>,
) {
  if (!operationId) return;

  const { remainingBatches } = await requireOpenAuditOperation(ctx, operationId, actor);

  if (remainingBatches <= 1) {
    await ctx.db.delete("auditLogOperations", operationId);

    return;
  }

  await ctx.db.patch("auditLogOperations", operationId, { remainingBatches: remainingBatches - 1 });
}

/**
 * Appends or extends an audit log entry, updates filter facets and record links, and paginates targets when batched or over 20.
 *
 * @throws {Error} If the newly inserted audit log entry cannot be read back.
 */
export async function appendAuditEntry(
  ctx: MutationCtx,
  actor: Infer<typeof auditActorValidator>,
  action: string,
  targets: AuditTarget[],
  eventId?: Id<"events">,
  operationId?: Id<"auditLogOperations">,
) {
  const operation = operationId ? await requireOpenAuditOperation(ctx, operationId, actor) : null;
  const earlier = operation?.entryId ? await ctx.db.get("auditLog", operation.entryId) : null;

  if (
    operation?.entryId &&
    (!earlier || earlier.action !== action || earlier.eventId !== eventId)
  ) {
    throw new ConvexError("Audit operation does not match this action. Start the action again.");
  }

  const paginatedTargets = targets.length > 20 || Boolean(operation);

  let entry = earlier;

  if (!entry) {
    const event = eventId ? await ctx.db.get("events", eventId) : null;
    const eventName = event?.orgId === actor.orgId ? event.name : undefined;

    const entryId = await ctx.db.insert("auditLog", {
      ...actor,
      action,
      eventId,
      eventName,
      targets: paginatedTargets ? [] : targets,
      paginatedTargets: paginatedTargets ? true : undefined,
      searchText: searchableText(
        [
          actor.actorName,
          actor.via?.clientName,
          action,
          eventName,
          ...(paginatedTargets ? [] : targets.map(({ label }) => label)),
        ].join(" "),
      ),
    });

    entry = await ctx.db.get("auditLog", entryId);

    if (!entry) shouldNeverHappen("Audit log entry was not stored");

    if (operation) await ctx.db.patch("auditLogOperations", operation._id, { entryId });

    await Promise.all([
      rememberAuditFilter(ctx, actor.orgId, "actor", actor.actorId, actor.actorName),
      rememberAuditFilter(ctx, actor.orgId, "action", action, action),
      eventId && eventName
        ? rememberAuditFilter(ctx, actor.orgId, "event", eventId, eventName)
        : null,
    ]);
  }

  const { _id: entryId, _creationTime: entryTime } = entry;

  const ids = new Set<string>(
    targets.flatMap(({ id, registrationId }) => (registrationId ? [id, registrationId] : [id])),
  );

  if (eventId) ids.add(eventId);

  await Promise.all([
    ...[...ids].map(async (recordId) => {
      const linked =
        earlier &&
        (await ctx.db
          .query("auditLogRecordLinks")
          .withIndex("by_entry_and_record_id", (q) =>
            q.eq("entryId", entryId).eq("recordId", recordId),
          )
          .first());

      if (!linked) {
        await ctx.db.insert("auditLogRecordLinks", {
          orgId: actor.orgId,
          entryId,
          recordId,
          entryTime,
        });
      }
    }),
    ...(paginatedTargets
      ? targets.map((target) => ctx.db.insert("auditLogTargets", { entryId, target }))
      : []),
  ]);
}

/** Checks whether a search term normalises to a valid Convex document ID for an auditable table or `checkoutSessions`. */
export function isAuditRecordId(ctx: QueryCtx, term: string) {
  return [
    ctx.db.normalizeId("organizations", term),
    ctx.db.normalizeId("events", term),
    ctx.db.normalizeId("registrations", term),
    ctx.db.normalizeId("tickets", term),
    ctx.db.normalizeId("waitlistEntries", term),
    ctx.db.normalizeId("memberships", term),
    ctx.db.normalizeId("users", term),
    ctx.db.normalizeId("allowlists", term),
    ctx.db.normalizeId("notifications", term),
    ctx.db.normalizeId("discountCodes", term),
    ctx.db.normalizeId("badgeTemplates", term),
    ctx.db.normalizeId("emailCampaigns", term),
    ctx.db.normalizeId("participantFields", term),
    ctx.db.normalizeId("checkoutSessions", term),
  ].some(Boolean);
}

const auditFallbackLabels: Partial<Record<AuditTable, string>> = {
  allowlists: "Allowlist",
  badgeTemplates: "Badge template",
  notifications: "Notification",
  users: "Profile",
};

type AuditedChange = {
  id: Id<AuditTable>;
  oldDoc: Doc<AuditTable> | null;
  newDoc: Doc<AuditTable> | null;
};

/** Wraps `ctx.db` with triggers for the configured audited tables and returns a `commit` callback that logs the diffed field changes. */
export function captureMemberAudit(
  ctx: MutationCtx,
  member: MemberActionContext,
  audit: MemberAudit,
  batchId?: Id<"auditLogOperations">,
) {
  const targets = new Map<string, AuditTarget>();
  let eventId: Id<"events"> | undefined;
  const triggers = new Triggers<DataModel>();

  const tables = Array.isArray(audit.table) ? audit.table : [audit.table];

  async function recordChange(table: AuditTable, { id, oldDoc, newDoc }: AuditedChange) {
    const document = newDoc ?? oldDoc;

    if (!document) return;

    const previous = targets.get(id);
    const changes = new Map(previous?.changes.map((change) => [change.field, change]));
    const beforeFields = auditDocumentFields(oldDoc);
    const afterFields = auditDocumentFields(newDoc);
    let changed = false;

    for (const [field, label] of Object.entries(auditFields[table])) {
      const before = beforeFields.get(field);
      const after = afterFields.get(field);

      if (JSON.stringify(before) === JSON.stringify(after)) continue;

      if (table === "tickets" && field === "checkIns") {
        const beforeKeys = ticketCheckInSessionKeys(before);
        const afterKeys = ticketCheckInSessionKeys(after);
        const event = "eventId" in document ? await ctx.db.get("events", document.eventId) : null;

        if (event && isMultiSessionEvent(event)) {
          const orderedIds = [
            ...event.checkInSessions.map((session) => session.id),
            ...[...beforeKeys, ...afterKeys].filter(
              (sessionId) => !findCheckInSession(event.checkInSessions, sessionId),
            ),
          ];

          for (const sessionId of new Set(orderedIds)) {
            const wasIn = beforeKeys.has(sessionId);
            const isIn = afterKeys.has(sessionId);

            if (wasIn === isIn) continue;

            const sessionName =
              findCheckInSession(event.checkInSessions, sessionId)?.name ?? sessionId;

            const sessionField = `Check-in: ${sessionName}`;
            changed = true;
            changes.set(sessionField, {
              field: sessionField,
              before: wasIn ? "checked-in" : "not-checked-in",
              after: isIn ? "checked-in" : "not-checked-in",
            });
          }
        } else {
          const wasIn = beforeKeys.size > 0;
          const isIn = afterKeys.size > 0;

          if (wasIn !== isIn) {
            changed = true;
            changes.set(label, {
              field: label,
              before: wasIn ? "checked-in" : "not-checked-in",
              after: isIn ? "checked-in" : "not-checked-in",
            });
          }
        }

        continue;
      }

      if (
        field === "fieldValues" &&
        oldDoc &&
        newDoc &&
        "fieldValues" in oldDoc &&
        "fieldValues" in newDoc
      ) {
        for (const change of diffParticipantAnswersAudit(oldDoc.fieldValues, newDoc.fieldValues)) {
          changed = true;
          changes.set(change.field, change);
        }

        continue;
      }

      if (table === "events" && field === "checkInSessions") {
        const diff = diffCheckInSessionsAudit(before, after);

        if (diff) {
          changed = true;
          changes.set(label, { field: label, ...diff });
        }

        continue;
      }

      const oldValue = auditValue(field, before, beforeFields);
      const newValue = auditValue(field, after, afterFields);

      if (oldValue === undefined && newValue === undefined) continue;

      changed = true;
      changes.set(
        label,
        oldValue === newValue
          ? { field: label }
          : { field: label, before: oldValue, after: newValue },
      );
    }

    if (oldDoc && newDoc && !changed) return;

    if ("eventId" in document) eventId = document.eventId;

    if (table === "events") eventId = ctx.db.normalizeId("events", id) ?? undefined;

    let label = "name" in document ? document.name : undefined;

    if ("attendeeName" in document) label = document.attendeeName;

    if ("label" in document) label = document.label;

    if ("code" in document) label = document.code;

    if ("subject" in document && table === "emailCampaigns") label = document.subject;

    if ("userId" in document) {
      const user = await ctx.db.get("users", document.userId);
      label = user?.name || user?.email;
    }

    if ("registrationId" in document) {
      const registration = await ctx.db.get("registrations", document.registrationId);
      label = registration?.attendeeName;
    }

    targets.set(id, {
      id,
      registrationId: "registrationId" in document ? document.registrationId : undefined,
      label: label ?? auditFallbackLabels[table] ?? id,
      changes: [...changes.values()],
    });
  }

  tables.forEach((table) => {
    triggers.register(table, async (_ctx, change) => await recordChange(table, change));
  });

  return {
    db: triggers.wrapDB(ctx).db,
    /** Patches a Registration and logs the change without reading it again: Convex counts every read of a document towards the mutation's limits, and `db.patch` adds two for the log. `stored` must be the whole document as it is now, read in this mutation and not written since. */
    patchReadRegistration: async (
      stored: Doc<"registrations">,
      fields: Partial<WithoutSystemFields<Doc<"registrations">>>,
    ) => {
      await ctx.db.patch("registrations", stored._id, fields);
      await recordChange("registrations", {
        id: stored._id,
        oldDoc: stored,
        newDoc: { ...stored, ...fields },
      });
    },
    commit: async (active?: boolean) => {
      if (targets.size > 0)
        await appendAuditEntry(
          ctx,
          auditActor(member),
          audit.action ?? audit.byActive[active === false ? "false" : "true"],
          [...targets.values()],
          eventId,
          batchId,
        );
    },
  };
}

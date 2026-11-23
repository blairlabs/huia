import { v, type Infer, type Value } from "convex/values";
import { z } from "zod";
import { Triggers } from "convex-helpers/server/triggers";
import type { DataModel, Doc, Id, TableNames } from "@/convex/_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "@/convex/_generated/server";
import type { MemberActionContext } from "@/convex/lib/auth";
import { auditTargetValidator } from "@/convex/tables/auditLog";

import type { auditFilterKind } from "@/shared/audit-log";
import { membershipRoleValidator } from "@/shared/permissions";

type AuditTarget = Infer<typeof auditTargetValidator>;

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
  },
  memberships: { role: "Role", status: "Status" },
  tickets: { checkIn: "Check-in", restriction: "Ticket status" },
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
    iconStorageId: "Icon",
    logoStorageId: "Logo",
    accentColor: "Accent colour",
    publicDescription: "Description",
    links: "Links",
    termsUrl: "Terms URL",
    privacyUrl: "Privacy URL",
    refundPolicyUrl: "Refund policy URL",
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

export type MemberAudit = { action: string; table: AuditTable | AuditTable[] };

const privateFields = new Set([
  "previewToken",
  "fieldValues",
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

function auditValue(field: string, value: Value | undefined): string | undefined {
  if (value === undefined) return undefined;

  if (privateFields.has(field) || field.endsWith("StorageId")) return "Set";

  const simple = simpleAuditValue.safeParse(value);

  if (simple.success) return String(simple.data).slice(0, 300);

  if (field === "checkIn" || field === "restriction") {
    return stateAuditValue.safeParse(value).data?.kind ?? "Set";
  }

  return "Set";
}

function auditDocumentFields(doc: Record<string, Value | undefined> | null) {
  return new Map(Object.entries(doc ?? {}));
}

export const auditActorValidator = v.object({
  orgId: v.id("organizations"),
  actorId: v.id("users"),
  actorName: v.string(),
  actorAvatarUrl: v.optional(v.string()),
  actorRole: membershipRoleValidator,
});

export function auditActor(member: Pick<MemberActionContext, "org" | "user" | "role">) {
  return {
    orgId: member.org._id,
    actorId: member.user._id,
    actorName: member.user.name || member.user.email,
    actorAvatarUrl: member.user.profilePictureUrl,
    actorRole: member.role,
  };
}

async function rememberAuditFilter(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  kind: Infer<typeof auditFilterKind>,
  value: string,
  label: string,
) {
  const existing = await ctx.db
    .query("auditLogFilterValues")
    .withIndex("by_org_and_kind_and_value_and_label", (q) =>
      q.eq("orgId", orgId).eq("kind", kind).eq("value", value).eq("label", label),
    )
    .unique();

  if (!existing) await ctx.db.insert("auditLogFilterValues", { orgId, kind, value, label });
}

export async function appendAuditEntry(
  ctx: MutationCtx,
  actor: Infer<typeof auditActorValidator>,
  action: string,
  targets: AuditTarget[],
  eventId?: Id<"events">,
  batchId?: string,
) {
  const earlier = batchId
    ? await ctx.db
        .query("auditLog")
        .withIndex("by_batch_and_org_and_actor_and_action_and_event", (q) =>
          q
            .eq("batchId", batchId)
            .eq("orgId", actor.orgId)
            .eq("actorId", actor.actorId)
            .eq("action", action)
            .eq("eventId", eventId),
        )
        .first()
    : null;

  const event = eventId ? await ctx.db.get("events", eventId) : null;
  const eventName = event?.name;

  const entryId =
    earlier?._id ??
    (await ctx.db.insert("auditLog", {
      ...actor,
      action,
      eventId,
      eventName,
      targets: batchId ? [] : targets,
      batchId,
      searchText: [
        actor.actorName,
        actor.actorId,
        action,
        eventName,
        eventId,
        ...targets.map(({ id, label, registrationId }) => `${id} ${label} ${registrationId ?? ""}`),
      ].join(" "),
    }));

  if (!earlier) {
    await Promise.all([
      rememberAuditFilter(ctx, actor.orgId, "actor", actor.actorId, actor.actorName),
      rememberAuditFilter(ctx, actor.orgId, "action", action, action),
      eventId && eventName
        ? rememberAuditFilter(ctx, actor.orgId, "event", eventId, eventName)
        : null,
    ]);
  }

  const linked = batchId
    ? targets
    : targets.filter(({ id, registrationId }) => registrationId || isAuditRecordId(ctx, id));

  await Promise.all(
    [...new Map(linked.map((target) => [target.registrationId ?? target.id, target])).values()].map(
      (target) =>
        ctx.db.insert("auditLogTargets", {
          orgId: actor.orgId,
          entryId,
          recordId: target.registrationId ?? target.id,
          target,
        }),
    ),
  );
}

export function isAuditRecordId(ctx: QueryCtx, term: string) {
  return [
    ctx.db.normalizeId("registrations", term),
    ctx.db.normalizeId("waitlistEntries", term),
    ctx.db.normalizeId("discountCodes", term),
  ].some(Boolean);
}

export const recordActionSuccess = internalMutation({
  args: {
    actor: auditActorValidator,
    action: v.string(),
    targets: v.array(auditTargetValidator),
    eventId: v.optional(v.id("events")),
  },
  returns: v.null(),
  handler: async (ctx, { actor, action, targets, eventId }) => {
    await appendAuditEntry(ctx, actor, action, targets, eventId);

    return null;
  },
});

export function captureMemberAudit(
  ctx: MutationCtx,
  member: MemberActionContext,
  audit?: MemberAudit,
  batchId?: string,
) {
  if (!audit) return { db: ctx.db, commit: async () => {} };

  const targets = new Map<string, AuditTarget>();
  let eventId: Id<"events"> | undefined;
  const triggers = new Triggers<DataModel>();

  const tables = Array.isArray(audit.table) ? audit.table : [audit.table];

  tables.forEach((table) => {
    triggers.register(table, async (_ctx, { id, oldDoc, newDoc }) => {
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

        const oldValue = auditValue(field, before);
        const newValue = auditValue(field, after);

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
        label: label ?? id,
        changes: [...changes.values()],
      });
    });
  });

  return {
    db: triggers.wrapDB(ctx).db,
    commit: async () => {
      if (targets.size > 0)
        await appendAuditEntry(
          ctx,
          auditActor(member),
          audit.action,
          [...targets.values()],
          eventId,
          batchId,
        );
    },
  };
}

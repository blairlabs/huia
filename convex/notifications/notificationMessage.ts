import { disputeStatusLabels } from "@/shared/payment-disputes";
import type { RegistrationCounts } from "@/convex/lib/registrationCounts";
import type { DisputeStatus } from "@/shared/payment-disputes";
import type { Doc } from "@/convex/_generated/dataModel";
import { v } from "convex/values";
import type { Infer } from "convex/values";
import { formatPrice } from "@/shared/money";
import type { EventStatus } from "@/shared/event-status";
import { formatEventSchedule } from "@/shared/event-schedule";
import type { EventScheduleEdit } from "@/shared/event-schedule";
import { safeText, truncate } from "@/shared/notification-content";
import type { NotificationEventType } from "@/shared/notification-events";
import { membershipRoleLabel } from "@/shared/permissions";
import type { MembershipRole } from "@/shared/permissions";
import type { NotificationDeliverySeed } from "@/convex/lib/emailSendSeed";
import { casesHandled } from "@/shared/defects";

const SUMMARY_LIMIT = 1_024;
const FIELD_LIMIT = 512;
const PERSON_LIMIT = 256;
const SUBJECT_LIMIT = 256;

/** Convex validator for a safe Notification message payload delivered across channels. */
export const notificationMessageValidator = v.object({
  title: v.string(),
  person: v.optional(v.string()),
  summary: v.string(),
  fields: v.array(
    v.object({
      label: v.string(),
      value: v.string(),
      inline: v.boolean(),
    }),
  ),
  url: v.optional(v.string()),
  timestamp: v.number(),
});

/** Convex validator for Notification delivery content, representing either a formatted message or a test ping. */
export const notificationContentValidator = v.union(
  v.object({ kind: v.literal("message"), message: notificationMessageValidator }),
  v.object({ kind: v.literal("test") }),
);

/** Discriminated union of Notification delivery payloads: either a formatted message or a test notification. */
export type NotificationContent = Infer<typeof notificationContentValidator>;

/** Arguments passed to internal Notification delivery actions, carrying the delivery seed. */
export type NotificationDeliveryRequest = { seed: NotificationDeliverySeed };

/** Safe Notification message payload containing a title, optional person name, summary, structured fields, optional URL, and timestamp. */
export type NotificationMessage = Infer<typeof notificationMessageValidator>;

/** Single key-value detail field included in a Notification message. */
export type NotificationMessageField = NotificationMessage["fields"][number];

/** Subset of Event fields and schedule metadata used to populate Notification messages. */
export type NotificationEventSummary = Pick<Doc<"events">, "name" | "capacity" | "status"> &
  EventScheduleEdit & {
    location?: string | null;
    counts?: Pick<RegistrationCounts, "registeredCount" | "heldCount" | "waitlistCount">;
  };

const COUNTED_KINDS: ReadonlySet<NotificationEventType> = new Set<NotificationEventType>([
  "registration.created",
  "registration.deleted",
  "registration.imported",
  "payment.received",
  "event.full",
  "event.space_available",
  "waitlist.joined",
  "waitlist.entry_deleted",
  "waitlist.imported",
]);

/** Report whether a kind's message shows Registration counts, so the Event summary for any other kind is built without reading them. */
export function showsRegistrationCounts(kind: NotificationEventType): boolean {
  return COUNTED_KINDS.has(kind);
}

/** Safe domain facts used to build a Notification message without exposing emails, Participant Field answers, or Ticket links. */
export type NotificationFacts = {
  kind: NotificationEventType;
  event?: NotificationEventSummary;
  eventName?: string;
  person?: string;
  count?: number;
  amountCents?: number;
  checkedInCount?: number;
  checkInSession?: { name: string; checkedInCount: number };
  dispute?: { status: DisputeStatus; checkedInAt: number | null; stripeUrl: string };
  campaign?: { subject: string; recipientCount: number };
  discount?: { code: string; maxUses?: number };
  previousStatus?: EventStatus;
  role?: MembershipRole;
  error?: string;
  url?: string;
  timestamp?: number;
};

function field(label: string, value: string, inline: boolean): NotificationMessageField {
  return {
    label: safeText(label, 256),
    value: safeText(value, FIELD_LIMIT),
    inline,
  };
}

function eventFields(event: NotificationEventSummary): NotificationMessageField[] {
  const fields = [field("Event", event.name, false)];
  const when = formatEventSchedule(event);

  if (when) fields.push(field("When", when, true));

  if (event.location) fields.push(field("Where", event.location, true));

  return fields;
}

function registrationFields(event: NotificationEventSummary): NotificationMessageField[] {
  const { counts } = event;

  if (!counts) return eventFields(event);

  return [...eventFields(event), field("Registrations", String(counts.registeredCount), true)];
}

function waitlistFields(event: NotificationEventSummary): NotificationMessageField[] {
  const { counts } = event;

  if (!counts) return eventFields(event);

  return [...eventFields(event), field("Waitlist", String(counts.waitlistCount), true)];
}

function checkedInFields(
  event: NotificationEventSummary,
  checkedInCount: number | undefined,
  session?: { name: string; checkedInCount: number },
): NotificationMessageField[] {
  if (session) {
    return [
      ...eventFields(event),
      field("Session", session.name, true),
      field("Checked in", String(session.checkedInCount), true),
    ];
  }

  if (checkedInCount === undefined) return eventFields(event);

  return [...eventFields(event), field("Checked in", String(checkedInCount), true)];
}

function fullFields(event: NotificationEventSummary): NotificationMessageField[] {
  return [...registrationFields(event), field("Capacity", String(event.capacity), true)];
}

function spaceAvailableFields(event: NotificationEventSummary): NotificationMessageField[] {
  const { counts, capacity } = event;
  const fields = eventFields(event);

  if (counts) {
    const spotsLeft = Math.max(0, capacity - counts.registeredCount - counts.heldCount);
    fields.push(field("Spots left", String(spotsLeft), true));
  }

  return [...fields, field("Capacity", String(capacity), true)];
}

/** Builds a channel-agnostic, safe Notification message from domain facts, truncating text fields to channel limits and defaulting the timestamp to now. */
export function buildNotificationMessage(facts: NotificationFacts): NotificationMessage {
  const timestamp = facts.timestamp ?? Date.now();
  const event = facts.event;
  const person = facts.person ? safeText(facts.person, PERSON_LIMIT) : undefined;
  const count = facts.count ?? 1;
  const amount = facts.amountCents === undefined ? "" : formatPrice(facts.amountCents);
  let title: string;
  let summary: string;
  let fields = event ? eventFields(event) : [];

  if (!event && facts.eventName) fields.push(field("Event", facts.eventName, false));

  switch (facts.kind) {
    case "registration.created":
      title = "New registration";
      summary = "registered.";
      fields = event ? registrationFields(event) : fields;
      break;
    case "registration.deleted":
      title = "Registration deleted";
      summary = person ? "was removed from the event." : `${count} registrations were deleted.`;
      fields = event ? registrationFields(event) : fields;
      break;
    case "registration.checked_in":
      title = "Checked in";
      summary = facts.checkInSession
        ? `checked in to ${safeText(facts.checkInSession.name, 80)}.`
        : "checked in.";
      fields = event ? checkedInFields(event, facts.checkedInCount, facts.checkInSession) : fields;
      break;
    case "registration.check_in_undone":
      title = "Check-in undone";
      summary = facts.checkInSession
        ? `had their check-in undone for ${safeText(facts.checkInSession.name, 80)}.`
        : "had their check-in undone.";
      fields = event ? checkedInFields(event, facts.checkedInCount, facts.checkInSession) : fields;
      break;
    case "registration.imported":
      title = "Registrations imported";
      summary = `${count} registrations imported.`;
      fields = event ? registrationFields(event) : fields;
      break;
    case "registration.updated":
      title = "Registration updated";
      summary = "was updated.";
      break;
    case "waitlist.joined":
      title = "New waitlist signup";
      summary = "joined the waitlist.";
      fields = event ? waitlistFields(event) : fields;
      break;
    case "waitlist.entry_deleted":
      title = "Waitlist entry deleted";
      summary = person
        ? "was removed from the waitlist."
        : `${count} waitlist entries were deleted.`;
      fields = event ? waitlistFields(event) : fields;
      break;
    case "waitlist.imported":
      title = "Waitlist entries imported";
      summary = `${count} waitlist entries imported.`;
      fields = event ? waitlistFields(event) : fields;
      break;
    case "event.published":
      title = "Event published";
      summary = "The event is now public.";
      break;
    case "event.updated":
      title = "Event updated";
      summary = "Event details were updated.";
      break;
    case "event.registration_opened":
      title = facts.previousStatus === "closed" ? "Registration reopened" : "Registration opened";
      summary =
        facts.previousStatus === "closed"
          ? "Registration is open again."
          : "Registration is now open.";
      break;
    case "event.closed":
      title = "Registration closed";
      summary = "The event is no longer open.";
      break;
    case "event.full":
      title = "Event full";
      summary = "The event reached its capacity.";
      fields = event ? fullFields(event) : fields;
      break;
    case "event.space_available":
      title = "Space available";
      summary = "A spot opened up on the event.";
      fields = event ? spaceAvailableFields(event) : fields;
      break;
    case "payment.disputed":
      title = "Payment dispute updated";
      summary = `has a payment dispute: ${(facts.dispute ? disputeStatusLabels[facts.dispute.status] : "update").toLowerCase()}.`;
      fields.push(field("Amount", amount, true));

      if (facts.dispute) {
        fields.push(field("Stripe dispute", facts.dispute.stripeUrl, false));

        if (facts.dispute.checkedInAt !== null) {
          fields.push(
            field("Already checked in", new Date(facts.dispute.checkedInAt).toISOString(), false),
          );
        }
      }

      break;
    case "payment.received":
      title = "Payment received";
      summary = `paid ${amount}.`;
      fields = event
        ? [...registrationFields(event), field("Amount", amount, true)]
        : [field("Amount", amount, true)];
      break;
    case "payment.refunded":
      title = "Payment refunded";
      summary = `had ${amount} refunded.`;
      fields = [...fields, field("Amount", amount, true)];
      break;
    case "payment.refund_failed":
      title = "Refund failed";
      summary = `had a refund fail for ${amount}.`;
      fields = [...fields, field("Amount", amount, true)];
      break;
    case "discount_code.depleted":
      title = "Discount code used up";
      summary = `Discount code ${safeText(facts.discount?.code ?? "", 80)} reached its usage cap.`;
      fields = event
        ? [...eventFields(event), field("Discount code", facts.discount?.code ?? "", true)]
        : [];
      break;
    case "discount_code.updated": {
      title = "Discount code updated";
      summary =
        count > 1
          ? `${count} discount codes were updated.`
          : `Discount code ${safeText(facts.discount?.code ?? "", 80)} was updated.`;

      const codeFields =
        count === 1 ? [field("Discount code", facts.discount?.code ?? "", true)] : [];

      fields = event ? [...eventFields(event), ...codeFields] : [];
      break;
    }

    case "campaign.scheduled":
      title = "Campaign scheduled";
      summary = `Campaign "${safeText(facts.campaign?.subject ?? "", SUBJECT_LIMIT)}" is scheduled.`;
      fields = event
        ? [...eventFields(event), field("Campaign", facts.campaign?.subject ?? "", true)]
        : [];
      break;
    case "campaign.sent":
      title = "Campaign sent";
      summary = `Campaign "${safeText(facts.campaign?.subject ?? "", SUBJECT_LIMIT)}" was sent.`;
      fields = event
        ? [
            ...eventFields(event),
            field("Campaign", facts.campaign?.subject ?? "", true),
            field("Recipients", String(facts.campaign?.recipientCount ?? 0), true),
          ]
        : [];
      break;
    case "campaign.failed":
      title = "Campaign delivery failed";
      summary = `A delivery for campaign "${safeText(facts.campaign?.subject ?? "", SUBJECT_LIMIT)}" failed.`;
      fields = event
        ? [...eventFields(event), field("Campaign", facts.campaign?.subject ?? "", true)]
        : [];
      break;
    case "membership.granted":
      title = "Access granted";
      summary = facts.role
        ? `was granted ${membershipRoleLabel(facts.role).toLowerCase()} access.`
        : "was granted access.";
      fields = facts.role ? [field("Role", membershipRoleLabel(facts.role), true)] : [];
      break;
    case "membership.revoked":
      title = "Access revoked";
      summary = facts.role
        ? `had ${membershipRoleLabel(facts.role).toLowerCase()} access revoked.`
        : "had access revoked.";
      fields = facts.role ? [field("Role", membershipRoleLabel(facts.role), true)] : [];
      break;
    case "allowlist.check_failed":
      title = "Allowlist check failed";
      summary = "An allowlist-only event couldn't check an email and turned the person away.";
      fields = [field("Error", facts.error ?? "", false)];
      break;
    default:
      return casesHandled(facts.kind);
  }

  const message: NotificationMessage = {
    title,
    summary: truncate(summary, SUMMARY_LIMIT),
    fields,
    timestamp,
  };

  if (person) message.person = person;

  if (facts.url) message.url = facts.url;

  return message;
}

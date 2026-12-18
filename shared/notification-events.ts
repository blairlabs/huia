import { z } from "zod";
import { zodToConvex } from "convex-helpers/server/zod4";
import { shouldNeverHappen } from "@/shared/defects";

/** Complete set of accepted Notification event keys, independent of display order. */
export const NOTIFICATION_EVENT_KEYS = [
  "registration.created",
  "registration.deleted",
  "registration.checked_in",
  "registration.check_in_undone",
  "registration.imported",
  "registration.updated",
  "waitlist.joined",
  "waitlist.entry_deleted",
  "waitlist.imported",
  "event.published",
  "event.updated",
  "event.registration_opened",
  "event.closed",
  "event.full",
  "event.space_available",
  "payment.disputed",
  "payment.received",
  "payment.refunded",
  "payment.refund_failed",
  "discount_code.depleted",
  "discount_code.updated",
  "campaign.scheduled",
  "campaign.sent",
  "campaign.failed",
  "membership.granted",
  "membership.revoked",
  "allowlist.check_failed",
] as const;

/** Validate a single event selection against the supported Notification keys, not their labels. */
export const notificationEventTypeSchema = z.enum(NOTIFICATION_EVENT_KEYS);

/** Convex validator for event keys stored in a Notification's enabled events. */
export const notificationEventType = zodToConvex(notificationEventTypeSchema);

/** Identifies an occurrence a Notification can report, whether or not it belongs to an Event. */
export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>;

/** Identifies a section in the Notification settings picker rather than a deliverable event. */
export type NotificationEventGroupKey =
  | "registrations"
  | "waitlist"
  | "event"
  | "payments"
  | "communications"
  | "access";

/** Picker copy, section and recommended-selection flag for one deliverable event kind. */
export type NotificationEventDefinition = {
  kind: NotificationEventType;
  group: NotificationEventGroupKey;
  label: string;
  description: string;
  recommended: boolean;
};

/** Catalogue of reportable events whose order determines how saved selections are normalised. */
export const NOTIFICATION_EVENT_DEFINITIONS: readonly NotificationEventDefinition[] = [
  {
    kind: "payment.disputed",
    group: "payments",
    label: "Payment dispute updated",
    description: "A payment dispute opens or changes status.",
    recommended: true,
  },
  {
    kind: "registration.created",
    group: "registrations",
    label: "New registration",
    description: "A participant registers for an event.",
    recommended: true,
  },
  {
    kind: "registration.deleted",
    group: "registrations",
    label: "Registration deleted",
    description: "An admin deletes a registration.",
    recommended: true,
  },
  {
    kind: "registration.checked_in",
    group: "registrations",
    label: "Checked in",
    description: "An admin or helper checks in a ticket.",
    recommended: true,
  },
  {
    kind: "registration.check_in_undone",
    group: "registrations",
    label: "Check-in undone",
    description: "An admin or helper undoes a check-in.",
    recommended: false,
  },
  {
    kind: "registration.imported",
    group: "registrations",
    label: "Registrations imported",
    description: "An admin imports registrations.",
    recommended: false,
  },
  {
    kind: "registration.updated",
    group: "registrations",
    label: "Registration updated",
    description: "An admin edits a registration.",
    recommended: false,
  },
  {
    kind: "waitlist.joined",
    group: "waitlist",
    label: "Waitlist signup",
    description: "Someone joins an event's waitlist.",
    recommended: true,
  },
  {
    kind: "waitlist.entry_deleted",
    group: "waitlist",
    label: "Entry deleted",
    description: "An admin removes a waitlist entry.",
    recommended: false,
  },
  {
    kind: "waitlist.imported",
    group: "waitlist",
    label: "Entries imported",
    description: "An admin imports waitlist entries.",
    recommended: false,
  },
  {
    kind: "event.published",
    group: "event",
    label: "Published",
    description: "A draft becomes public.",
    recommended: true,
  },
  {
    kind: "event.updated",
    group: "event",
    label: "Event updated",
    description: "An admin edits event details.",
    recommended: false,
  },
  {
    kind: "event.registration_opened",
    group: "event",
    label: "Registration opened",
    description: "An event becomes open.",
    recommended: true,
  },
  {
    kind: "event.closed",
    group: "event",
    label: "Closed",
    description: "An event is no longer open.",
    recommended: true,
  },
  {
    kind: "event.full",
    group: "event",
    label: "Full",
    description: "An event reaches its capacity.",
    recommended: true,
  },
  {
    kind: "event.space_available",
    group: "event",
    label: "Space available",
    description: "A full event gets a free spot.",
    recommended: false,
  },
  {
    kind: "payment.received",
    group: "payments",
    label: "Payment received",
    description: "A paid checkout completes.",
    recommended: true,
  },
  {
    kind: "payment.refunded",
    group: "payments",
    label: "Payment refunded",
    description: "A checkout payment is refunded.",
    recommended: true,
  },
  {
    kind: "payment.refund_failed",
    group: "payments",
    label: "Refund failed",
    description: "A refund needs attention.",
    recommended: true,
  },
  {
    kind: "discount_code.depleted",
    group: "payments",
    label: "Discount code used up",
    description: "A discount code reaches its usage cap.",
    recommended: false,
  },
  {
    kind: "discount_code.updated",
    group: "payments",
    label: "Discount code updated",
    description: "An admin changes a discount code.",
    recommended: false,
  },
  {
    kind: "campaign.scheduled",
    group: "communications",
    label: "Campaign scheduled",
    description: "An admin schedules a campaign.",
    recommended: false,
  },
  {
    kind: "campaign.sent",
    group: "communications",
    label: "Campaign sent",
    description: "A campaign finishes sending.",
    recommended: false,
  },
  {
    kind: "campaign.failed",
    group: "communications",
    label: "Campaign delivery failed",
    description: "A campaign has a failed delivery.",
    recommended: false,
  },
  {
    kind: "membership.granted",
    group: "access",
    label: "Access granted",
    description: "An admin grants or changes someone's access.",
    recommended: true,
  },
  {
    kind: "membership.revoked",
    group: "access",
    label: "Access revoked",
    description: "An admin revokes someone's access.",
    recommended: true,
  },
  {
    kind: "allowlist.check_failed",
    group: "access",
    label: "Allowlist check failed",
    description: "An allowlist-only event can't check an email.",
    recommended: true,
  },
];

/** Canonical order for selected event keys, regardless of input order or picker grouping. */
export const NOTIFICATION_EVENT_ORDER: readonly NotificationEventType[] =
  NOTIFICATION_EVENT_DEFINITIONS.map((definition) => definition.kind);

const NOTIFICATION_EVENT_GROUP_HEADINGS: readonly {
  key: NotificationEventGroupKey;
  label: string;
}[] = [
  { key: "registrations", label: "Registrations" },
  { key: "waitlist", label: "Waitlist" },
  { key: "event", label: "Event" },
  { key: "payments", label: "Payments" },
  { key: "communications", label: "Communications" },
  { key: "access", label: "Access" },
];

/** Notification picker sections in heading order, with catalogue order preserved within each section. */
export const NOTIFICATION_EVENT_GROUPS: readonly {
  key: NotificationEventGroupKey;
  label: string;
  definitions: readonly NotificationEventDefinition[];
}[] = NOTIFICATION_EVENT_GROUP_HEADINGS.map((group) => {
  const definitions: NotificationEventDefinition[] = [];

  for (const definition of NOTIFICATION_EVENT_DEFINITIONS) {
    if (definition.group === group.key) definitions.push(definition);
  }

  return { key: group.key, label: group.label, definitions };
});

/**
 * Look up catalogue metadata for a known Notification event key.
 *
 * @throws {Error} If the catalogue is missing a definition for the key.
 */
export function notificationEventDefinition(
  kind: NotificationEventType,
): NotificationEventDefinition {
  const definition = NOTIFICATION_EVENT_DEFINITIONS.find((candidate) => candidate.kind === kind);

  if (!definition) shouldNeverHappen(`Unknown notification event: ${kind}`);

  return definition;
}

/**
 * Return the short settings label for a known event kind, not the Notification message title.
 *
 * @throws {Error} If the catalogue is missing a definition for the key.
 */
export function notificationEventLabel(kind: NotificationEventType): string {
  return notificationEventDefinition(kind).label;
}

/** Return a fresh selection of catalogue-recommended event keys in canonical order. */
export function recommendedNotificationEvents(): NotificationEventType[] {
  const events: NotificationEventType[] = [];

  for (const definition of NOTIFICATION_EVENT_DEFINITIONS) {
    if (definition.recommended) events.push(definition.kind);
  }

  return events;
}

/** Remove duplicate selections and return the remaining keys in catalogue order. */
export function normalizeNotificationEvents(
  values: readonly NotificationEventType[],
): NotificationEventType[] {
  return NOTIFICATION_EVENT_ORDER.filter((kind) => values.includes(kind));
}

import { z } from "zod";
import { zodToConvex } from "convex-helpers/server/zod4";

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

export const notificationEventTypeSchema = z.enum(NOTIFICATION_EVENT_KEYS);

export const notificationEventType = zodToConvex(notificationEventTypeSchema);

export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>;

export type NotificationEventGroupKey =
  | "registrations"
  | "waitlist"
  | "event"
  | "payments"
  | "communications"
  | "access";

export type NotificationEventDefinition = {
  kind: NotificationEventType;
  group: NotificationEventGroupKey;
  label: string;
  description: string;
  recommended: boolean;
};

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
    description: "A Participant registers for an Event.",
    recommended: true,
  },
  {
    kind: "registration.deleted",
    group: "registrations",
    label: "Registration deleted",
    description: "An Admin deletes a Registration.",
    recommended: true,
  },
  {
    kind: "registration.checked_in",
    group: "registrations",
    label: "Checked in",
    description: "An Admin checks in a Ticket.",
    recommended: true,
  },
  {
    kind: "registration.check_in_undone",
    group: "registrations",
    label: "Check-in undone",
    description: "An Admin undoes a Check-in.",
    recommended: false,
  },
  {
    kind: "registration.imported",
    group: "registrations",
    label: "Registrations imported",
    description: "An Admin imports Registrations.",
    recommended: false,
  },
  {
    kind: "registration.updated",
    group: "registrations",
    label: "Registration updated",
    description: "An Admin edits a Registration.",
    recommended: false,
  },
  {
    kind: "waitlist.joined",
    group: "waitlist",
    label: "Waitlist signup",
    description: "Someone joins an Event's Waitlist.",
    recommended: true,
  },
  {
    kind: "waitlist.entry_deleted",
    group: "waitlist",
    label: "Entry deleted",
    description: "An Admin removes a Waitlist Entry.",
    recommended: false,
  },
  {
    kind: "waitlist.imported",
    group: "waitlist",
    label: "Entries imported",
    description: "An Admin imports Waitlist Entries.",
    recommended: false,
  },
  {
    kind: "event.published",
    group: "event",
    label: "Published",
    description: "A Draft becomes public.",
    recommended: true,
  },
  {
    kind: "event.updated",
    group: "event",
    label: "Event updated",
    description: "An Admin edits Event details.",
    recommended: false,
  },
  {
    kind: "event.registration_opened",
    group: "event",
    label: "Registration opened",
    description: "An Event starts accepting registrations.",
    recommended: true,
  },
  {
    kind: "event.closed",
    group: "event",
    label: "Closed",
    description: "An Event stops accepting registrations.",
    recommended: true,
  },
  {
    kind: "event.full",
    group: "event",
    label: "Full",
    description: "An Event reaches its Capacity.",
    recommended: true,
  },
  {
    kind: "event.space_available",
    group: "event",
    label: "Space available",
    description: "A Full Event gets a free spot.",
    recommended: false,
  },
  {
    kind: "payment.received",
    group: "payments",
    label: "Payment received",
    description: "A paid Checkout completes.",
    recommended: true,
  },
  {
    kind: "payment.refunded",
    group: "payments",
    label: "Payment refunded",
    description: "A Checkout payment is refunded.",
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
    description: "A Discount Code reaches its usage cap.",
    recommended: false,
  },
  {
    kind: "discount_code.updated",
    group: "payments",
    label: "Discount code updated",
    description: "An Admin changes a Discount Code.",
    recommended: false,
  },
  {
    kind: "campaign.scheduled",
    group: "communications",
    label: "Campaign scheduled",
    description: "An Admin schedules a Campaign.",
    recommended: false,
  },
  {
    kind: "campaign.sent",
    group: "communications",
    label: "Campaign sent",
    description: "A Campaign finishes sending.",
    recommended: false,
  },
  {
    kind: "campaign.failed",
    group: "communications",
    label: "Campaign delivery failed",
    description: "A Campaign has a failed delivery.",
    recommended: false,
  },
  {
    kind: "membership.granted",
    group: "access",
    label: "Admin access granted",
    description: "An Admin grants someone access.",
    recommended: true,
  },
  {
    kind: "membership.revoked",
    group: "access",
    label: "Admin access revoked",
    description: "An Admin revokes someone's access.",
    recommended: true,
  },
  {
    kind: "allowlist.check_failed",
    group: "access",
    label: "Allowlist check failed",
    description: "An allowlist-only Event can't check an email.",
    recommended: true,
  },
];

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

export function notificationEventDefinition(
  kind: NotificationEventType,
): NotificationEventDefinition {
  const definition = NOTIFICATION_EVENT_DEFINITIONS.find((candidate) => candidate.kind === kind);

  if (!definition) throw new Error(`Unknown notification event: ${kind}`);

  return definition;
}

export function notificationEventLabel(kind: NotificationEventType): string {
  return notificationEventDefinition(kind).label;
}

export function recommendedNotificationEvents(): NotificationEventType[] {
  const events: NotificationEventType[] = [];

  for (const definition of NOTIFICATION_EVENT_DEFINITIONS) {
    if (definition.recommended) events.push(definition.kind);
  }

  return events;
}

export function normalizeNotificationEvents(
  values: readonly NotificationEventType[],
): NotificationEventType[] {
  return NOTIFICATION_EVENT_ORDER.filter((kind) => values.includes(kind));
}

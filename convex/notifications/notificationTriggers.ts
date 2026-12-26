import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { findAppUrl } from "@/convex/lib/appUrl";
import { notificationEventSummary } from "@/convex/notifications/notificationEventSummary";
import {
  deliverableNotifications,
  scheduleNotificationEvent,
} from "@/convex/notifications/notificationDelivery";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import {
  buildNotificationMessage,
  showsRegistrationCounts,
} from "@/convex/notifications/notificationMessage";
import type { NotificationFacts } from "@/convex/notifications/notificationMessage";

type EventDashboardSection = "participants" | "waitlist" | "settings" | "communications";

function dashboardUrl(path: string): string | undefined {
  const appUrl = findAppUrl();

  return appUrl ? `${appUrl}/dashboard/${path}` : undefined;
}

/** Builds an absolute dashboard URL for an Event section with an optional query string, or returns `undefined` when no app URL is configured. */
export function eventDashboardUrl(
  eventId: Id<"events">,
  section: EventDashboardSection,
  search = "",
): string | undefined {
  return dashboardUrl(`events/${eventId}/${section}${search}`);
}

/** Builds the absolute dashboard URL for the Access screen, or returns `undefined` when no app URL is configured. */
export function accessDashboardUrl(): string | undefined {
  return dashboardUrl("access");
}

/** Builds the absolute dashboard URL for the Allowlist settings screen, or returns `undefined` when no app URL is configured. */
export function allowlistSettingsUrl(): string | undefined {
  return dashboardUrl("settings/allowlist");
}

/**
 * Builds a Notification message from Event facts and schedules delivery to every enabled, ready Notification for the organisation, returning the number of scheduled deliveries.
 * The Event's Registration counts are read only when a Notification that shows them will be delivered, so other writes don't conflict with Registrations.
 */
export async function scheduleEventNotification(
  ctx: MutationCtx,
  {
    orgId,
    event,
    ...facts
  }: Omit<NotificationFacts, "event"> & {
    orgId: Id<"organizations">;
    event?: Doc<"events">;
  },
): Promise<number> {
  if ((await deliverableNotifications(ctx, orgId, facts.kind)).length === 0) return 0;

  const counts =
    event && showsRegistrationCounts(facts.kind)
      ? await readRegistrationCounts(ctx, event._id)
      : undefined;

  const message = buildNotificationMessage({
    ...facts,
    event: event ? notificationEventSummary(event, counts) : undefined,
  });

  return await scheduleNotificationEvent(ctx, { orgId, kind: facts.kind, message });
}

/** Return the Notification kinds a Registration sends: a Payment too when it was paid for. */
export function registrationNotificationKinds(
  amountCents = 0,
): Array<"registration.created" | "payment.received"> {
  return amountCents > 0 ? ["registration.created", "payment.received"] : ["registration.created"];
}

/** Build and schedule the Notifications for one Registration on `event`, reading its counts only when one will be delivered. */
export async function scheduleRegistrationNotifications(
  ctx: MutationCtx,
  event: Doc<"events">,
  facts: { person: string; amountCents?: number; timestamp?: number },
): Promise<void> {
  const { amountCents, ...shared } = facts;

  for (const kind of registrationNotificationKinds(amountCents)) {
    await scheduleEventNotification(ctx, {
      ...shared,
      orgId: event.orgId,
      kind,
      event,
      amountCents: kind === "payment.received" ? amountCents : undefined,
      url: eventDashboardUrl(event._id, "participants"),
    });
  }
}

import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { findAppUrl } from "@/convex/lib/appUrl";
import { notificationEventSummary } from "@/convex/notifications/notificationEventSummary";
import { scheduleNotificationEvent } from "@/convex/notifications/notificationDelivery";
import type { NotificationEventType } from "@/shared/notification-events";
import { buildNotificationMessage } from "@/convex/notifications/notificationMessage";
import type { NotificationFacts } from "@/convex/notifications/notificationMessage";

type EventDashboardSection = "participants" | "waitlist" | "settings" | "communications";

/** Builds an absolute dashboard URL for an Event section with an optional query string, or returns `undefined` when no app URL is configured. */
export function eventDashboardUrl(
  eventId: Id<"events">,
  section: EventDashboardSection,
  search = "",
): string | undefined {
  const appUrl = findAppUrl();

  return appUrl ? `${appUrl}/dashboard/events/${eventId}/${section}${search}` : undefined;
}

/** Builds the absolute dashboard URL for the Access screen, or returns `undefined` when no app URL is configured. */
export function accessDashboardUrl(): string | undefined {
  const appUrl = findAppUrl();

  return appUrl ? `${appUrl}/dashboard/access` : undefined;
}

/** Builds the absolute dashboard URL for the Allowlist settings screen, or returns `undefined` when no app URL is configured. */
export function allowlistSettingsUrl(): string | undefined {
  const appUrl = findAppUrl();

  return appUrl ? `${appUrl}/dashboard/settings/allowlist` : undefined;
}

/** Builds a Notification message from Event facts and schedules delivery to every enabled, ready Notification for the organisation, returning the number of scheduled deliveries. */
export async function scheduleEventNotification(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    kind: NotificationEventType;
    event?: Doc<"events">;
    eventName?: string;
    person?: string;
    count?: number;
    amountCents?: number;
    checkInSession?: NotificationFacts["checkInSession"];
    dispute?: NotificationFacts["dispute"];
    campaign?: NotificationFacts["campaign"];
    discount?: NotificationFacts["discount"];
    previousStatus?: NotificationFacts["previousStatus"];
    role?: NotificationFacts["role"];
    error?: string;
    url?: string;
  },
): Promise<number> {
  const message = buildNotificationMessage({
    kind: args.kind,
    event: args.event ? notificationEventSummary(args.event) : undefined,
    eventName: args.eventName,
    person: args.person,
    count: args.count,
    amountCents: args.amountCents,
    checkInSession: args.checkInSession,
    dispute: args.dispute,
    campaign: args.campaign,
    discount: args.discount,
    previousStatus: args.previousStatus,
    role: args.role,
    error: args.error,
    url: args.url,
  });

  return await scheduleNotificationEvent(ctx, {
    orgId: args.orgId,
    kind: args.kind,
    message,
  });
}

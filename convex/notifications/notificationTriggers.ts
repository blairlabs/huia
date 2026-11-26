import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { findAppUrl } from "@/convex/lib/appUrl";
import { notificationEventSummary } from "@/convex/notifications/notificationEventSummary";
import { scheduleNotificationEvent } from "@/convex/notifications/notificationDelivery";
import type { NotificationEventType } from "@/shared/notification-events";
import {
  buildNotificationMessage,
  type NotificationFacts,
} from "@/convex/notifications/notificationMessage";

type EventDashboardSection = "participants" | "waitlist" | "settings" | "communications";

export function eventDashboardUrl(
  eventId: Id<"events">,
  section: EventDashboardSection,
  search = "",
): string | undefined {
  const appUrl = findAppUrl();

  return appUrl ? `${appUrl}/dashboard/events/${eventId}/${section}${search}` : undefined;
}

export function accessDashboardUrl(): string | undefined {
  const appUrl = findAppUrl();

  return appUrl ? `${appUrl}/dashboard/access` : undefined;
}

export function allowlistSettingsUrl(): string | undefined {
  const appUrl = findAppUrl();

  return appUrl ? `${appUrl}/dashboard/settings/allowlist` : undefined;
}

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

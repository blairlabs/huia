import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { findAppUrl } from "../lib/appUrl";
import { notificationEventSummary } from "./notificationEventSummary";
import { scheduleNotificationEvent } from "./notificationDelivery";
import type { NotificationEventType } from "@/shared/notification-events";
import { buildNotificationMessage, type NotificationFacts } from "./notificationMessage";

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

export async function scheduleEventNotification(
  ctx: MutationCtx,
  args: {
    orgId: Id<"organizations">;
    kind: NotificationEventType;
    event?: Doc<"events">;
    person?: string;
    count?: number;
    amountCents?: number;
    campaign?: NotificationFacts["campaign"];
    discount?: NotificationFacts["discount"];
    previousStatus?: NotificationFacts["previousStatus"];
    url?: string;
  },
): Promise<void> {
  const message = buildNotificationMessage({
    kind: args.kind,
    event: args.event ? notificationEventSummary(args.event) : undefined,
    person: args.person,
    count: args.count,
    amountCents: args.amountCents,
    campaign: args.campaign,
    discount: args.discount,
    previousStatus: args.previousStatus,
    url: args.url,
  });

  await scheduleNotificationEvent(ctx, {
    orgId: args.orgId,
    kind: args.kind,
    message,
  });
}

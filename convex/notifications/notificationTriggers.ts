import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { findAppUrl } from "@/convex/lib/appUrl";
import { notificationEventSummary } from "@/convex/notifications/notificationEventSummary";
import { scheduleNotificationEvent } from "@/convex/notifications/notificationDelivery";
import { buildNotificationMessage } from "@/convex/notifications/notificationMessage";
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

/** Builds a Notification message from Event facts and schedules delivery to every enabled, ready Notification for the organisation, returning the number of scheduled deliveries. */
export async function scheduleEventNotification(
  ctx: MutationCtx,
  {
    orgId,
    event,
    ...facts
  }: Omit<NotificationFacts, "event" | "timestamp"> & {
    orgId: Id<"organizations">;
    event?: Doc<"events">;
  },
): Promise<number> {
  const message = buildNotificationMessage({
    ...facts,
    event: event ? notificationEventSummary(event) : undefined,
  });

  return await scheduleNotificationEvent(ctx, { orgId, kind: facts.kind, message });
}

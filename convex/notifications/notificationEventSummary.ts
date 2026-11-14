import type { Doc } from "@/convex/_generated/dataModel";
import type { NotificationEventSummary } from "@/convex/notifications/notificationMessage";

export function notificationEventSummary(event: Doc<"events">): NotificationEventSummary {
  return {
    name: event.name,
    startDate: event.startDate,
    endDate: event.endDate,
    location: event.location,
    registeredCount: event.registeredCount,
    waitlistCount: event.waitlistCount,
    checkedInCount: event.checkedInCount,
    heldCount: event.heldCount,
    capacity: event.capacity,
    status: event.status,
  };
}

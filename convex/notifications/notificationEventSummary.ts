import { eventSchedule } from "@/shared/event-schedule";
import type { Doc } from "@/convex/_generated/dataModel";
import type { NotificationEventSummary } from "@/convex/notifications/notificationMessage";

/** Extract the safe Event summary fields (schedule, location, counts, Capacity, and status) included in Notification messages. */
export function notificationEventSummary(event: Doc<"events">): NotificationEventSummary {
  return {
    name: event.name,
    ...eventSchedule(event),
    location: event.location,
    registeredCount: event.registeredCount,
    waitlistCount: event.waitlistCount,
    checkedInCount: event.checkedInCount,
    heldCount: event.heldCount,
    capacity: event.capacity,
    status: event.status,
  };
}

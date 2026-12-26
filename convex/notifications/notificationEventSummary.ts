import { eventSchedule } from "@/shared/event-schedule";
import type { Doc } from "@/convex/_generated/dataModel";
import type { RegistrationCounts } from "@/convex/lib/registrationCounts";
import type { NotificationEventSummary } from "@/convex/notifications/notificationMessage";

/** Extract the safe Event summary fields (schedule, location, counts, Capacity, and status) included in Notification messages, with Registration counts only when `counts` is given. */
export function notificationEventSummary(
  event: Doc<"events">,
  counts?: RegistrationCounts,
): NotificationEventSummary {
  return {
    name: event.name,
    ...eventSchedule(event),
    location: event.location,
    registeredCount: counts?.registeredCount,
    waitlistCount: event.waitlistCount,
    heldCount: counts?.heldCount,
    capacity: event.capacity,
    status: event.status,
  };
}

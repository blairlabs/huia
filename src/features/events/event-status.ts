import type { BadgeProps } from "@/components/ui/badge";
import { eventLastDaySort } from "@/shared/event-schedule";
import type { EventSchedule } from "@/shared/event-schedule";
import type { EventStatus, PublishTarget } from "@/shared/event-status";
import { casesHandled } from "@/shared/defects";

/** Returns the human-readable label for a stored Event status. */
export function eventStatusLabel(status: EventStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "waitlist":
      return "Waitlist";
    case "open":
      return "Open";
    case "closed":
      return "Closed";
    default:
      return casesHandled(status);
  }
}

/** Maps each Event status to its badge variant: success for Open, warning for Waitlist, and outline for Draft and Closed. */
export function eventStatusBadgeVariant(status: EventStatus): BadgeProps["variant"] {
  switch (status) {
    case "open":
      return "success";
    case "waitlist":
      return "warning";
    case "closed":
    case "draft":
      return "outline";
    default:
      return casesHandled(status);
  }
}

/** Classification of an Event's schedule relative to today for choosing a publish target. */
export type PublishDate = "upcoming" | "past" | "unset";

/** Classifies a schedule as past once its last day falls before `today`, upcoming when its last day is today or later, or unset without a start date; dates are UTC-midnight calendar days. */
export function publishDate(schedule: EventSchedule, today: number): PublishDate {
  if (schedule.startDate === undefined) return "unset";

  return eventLastDaySort(schedule) < today ? "past" : "upcoming";
}

/** Preferred status when first publishing an Event: Open for upcoming Events, otherwise Waitlist. */
export function suggestedPublishTarget(date: PublishDate): PublishTarget {
  return date === "upcoming" ? "open" : "waitlist";
}

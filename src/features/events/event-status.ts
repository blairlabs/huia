import type { BadgeProps } from "@/components/ui/badge";
import type { EventStatus } from "@/shared/event-status";

export function eventStatusLabel(status: EventStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "waitlist":
      return "Waitlist";
    case "accepting":
      return "Accepting registrations";
    case "closed":
      return "Closed";
  }
}

export function eventStatusBadgeVariant(status: EventStatus): BadgeProps["variant"] {
  switch (status) {
    case "accepting":
      return "success";
    case "waitlist":
      return "warning";
    case "closed":
    case "draft":
      return "outline";
  }
}

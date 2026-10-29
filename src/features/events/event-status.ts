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

export function eventStatusBadgeVariant(status: EventStatus): "default" | "secondary" | "outline" {
  switch (status) {
    case "accepting":
      return "default";
    case "waitlist":
      return "secondary";
    case "closed":
    case "draft":
      return "outline";
  }
}

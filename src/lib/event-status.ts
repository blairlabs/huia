import type { Doc } from "@/convex/_generated/dataModel";

export type EventStatus = Doc<"events">["status"];

export function isPublicEventStatus(status: EventStatus): boolean {
  return status === "waitlist" || status === "accepting" || status === "closed";
}

export function isAcceptingRegistrations(status: EventStatus): boolean {
  return status === "accepting";
}

export function isWaitlistStatus(status: EventStatus): boolean {
  return status === "waitlist";
}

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

export function nextEventStatuses(status: EventStatus): EventStatus[] {
  switch (status) {
    case "draft":
      return ["waitlist", "accepting"];
    case "waitlist":
      return ["accepting"];
    case "accepting":
      return ["closed"];
    case "closed":
      return ["accepting"];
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

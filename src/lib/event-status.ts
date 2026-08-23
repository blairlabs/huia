import type { Doc } from "@/convex/_generated/dataModel";

export type EventStatus = Doc<"events">["status"];

export function isPublicEventStatus(status: EventStatus): boolean {
  return (
    status === "waitlist" || status === "accepting" || status === "closed" || status === "published"
  );
}

export function isAcceptingRegistrations(status: EventStatus, registrationOpen?: boolean): boolean {
  if (status === "accepting") return true;
  if (status === "published") return registrationOpen !== false;
  return false;
}

export function isWaitlistStatus(status: EventStatus): boolean {
  return status === "waitlist";
}

export function eventStatusLabel(status: EventStatus, registrationOpen?: boolean): string {
  if (status === "published" && registrationOpen === false) return "Closed";
  switch (status) {
    case "draft":
      return "Draft";
    case "waitlist":
      return "Waitlist";
    case "accepting":
    case "published":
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
    case "published":
      return ["closed"];
    case "closed":
      return ["accepting"];
  }
}

export function eventStatusBadgeVariant(
  status: EventStatus,
  registrationOpen?: boolean,
): "default" | "secondary" | "outline" {
  if (status === "published" && registrationOpen === false) return "outline";
  switch (status) {
    case "accepting":
    case "published":
      return "default";
    case "waitlist":
      return "secondary";
    case "closed":
    case "draft":
      return "outline";
  }
}

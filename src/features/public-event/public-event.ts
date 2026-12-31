import type { EventStatus } from "@/shared/event-status";
import { casesHandled } from "@/shared/defects";

/** The registration options a Public Event page can offer to a visitor. */
export type PublicEventAvailability =
  | { readonly kind: "preview" }
  | { readonly kind: "waitlist-open" }
  | { readonly kind: "open-available" }
  | { readonly kind: "open-full" }
  | { readonly kind: "closed" };

/**
 * Resolves a Public Event's availability, treating Draft as preview and marking an Open Event full
 * only when `isFull` already accounts for the visitor's own Seat holds.
 */
export function publicEventAvailability({
  mode,
  status,
  isFull,
  ownSeatHoldsCounted,
}: {
  readonly mode: "public" | "preview";
  readonly status: EventStatus;
  readonly isFull: boolean;
  readonly ownSeatHoldsCounted: boolean;
}): PublicEventAvailability {
  if (mode === "preview") return { kind: "preview" };

  switch (status) {
    case "draft":
      return { kind: "preview" };
    case "waitlist":
      return { kind: "waitlist-open" };
    case "open":
      return { kind: isFull && ownSeatHoldsCounted ? "open-full" : "open-available" };
    case "closed":
      return { kind: "closed" };
    default:
      return casesHandled(status);
  }
}

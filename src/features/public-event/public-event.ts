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
 * only when `spotsRemaining` is zero after adding the visitor's own Seat holds back to
 * `spotsRemaining`.
 */
export function publicEventAvailability({
  mode,
  status,
  spotsRemaining,
  ownSeatHoldsCounted,
}: {
  readonly mode: "public" | "preview";
  readonly status: EventStatus;
  readonly spotsRemaining: number | null;
  readonly ownSeatHoldsCounted: boolean;
}): PublicEventAvailability {
  if (mode === "preview") return { kind: "preview" };

  switch (status) {
    case "draft":
      return { kind: "preview" };
    case "waitlist":
      return { kind: "waitlist-open" };
    case "open":
      return spotsRemaining === 0 && ownSeatHoldsCounted
        ? { kind: "open-full" }
        : { kind: "open-available" };
    case "closed":
      return { kind: "closed" };
    default:
      return casesHandled(status);
  }
}

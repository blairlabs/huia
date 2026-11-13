import type { EventStatus } from "@/shared/event-status";

export type PublicEventAvailability =
  | { readonly kind: "preview" }
  | { readonly kind: "waitlist-open" }
  | { readonly kind: "accepting-available" }
  | { readonly kind: "accepting-full" }
  | { readonly kind: "closed" };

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
    case "accepting":
      return spotsRemaining === 0 && ownSeatHoldsCounted
        ? { kind: "accepting-full" }
        : { kind: "accepting-available" };
    case "closed":
      return { kind: "closed" };
  }
}

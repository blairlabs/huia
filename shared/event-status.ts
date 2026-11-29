import type { Doc } from "@/convex/_generated/dataModel";

export type EventStatus = Doc<"events">["status"];

export const EVENT_STATUSES = [
  "draft",
  "waitlist",
  "open",
  "closed",
] as const satisfies readonly EventStatus[];

export const PUBLIC_EVENT_STATUSES = [
  "waitlist",
  "open",
  "closed",
] as const satisfies readonly EventStatus[];

export type EventLifecycleEvent =
  | "publish-to-waitlist"
  | "publish-open"
  | "open-registrations"
  | "close-registrations"
  | "reopen-registrations";

export type EventLifecycle =
  | { readonly status: "draft"; readonly isPublic: false; readonly previewLinkAvailable: true }
  | { readonly status: "waitlist"; readonly isPublic: true; readonly previewLinkAvailable: false }
  | { readonly status: "open"; readonly isPublic: true; readonly previewLinkAvailable: false }
  | { readonly status: "closed"; readonly isPublic: true; readonly previewLinkAvailable: false };

type EventStatusTransition = {
  readonly from: EventStatus;
  readonly to: EventStatus;
  readonly event: EventLifecycleEvent;
};

const eventLifecycles: Record<EventStatus, EventLifecycle> = {
  draft: { status: "draft", isPublic: false, previewLinkAvailable: true },
  waitlist: { status: "waitlist", isPublic: true, previewLinkAvailable: false },
  open: { status: "open", isPublic: true, previewLinkAvailable: false },
  closed: { status: "closed", isPublic: true, previewLinkAvailable: false },
};

const eventStatusTransitions = [
  { from: "draft", to: "waitlist", event: "publish-to-waitlist" },
  { from: "draft", to: "open", event: "publish-open" },
  { from: "waitlist", to: "open", event: "open-registrations" },
  { from: "open", to: "closed", event: "close-registrations" },
  { from: "closed", to: "open", event: "reopen-registrations" },
] as const satisfies readonly EventStatusTransition[];

type PublishTransition = Extract<(typeof eventStatusTransitions)[number], { from: "draft" }>;

export type PublishTarget = PublishTransition["to"];

export type EventStatusTransitionResult =
  | { readonly kind: "unchanged"; readonly status: EventStatus }
  | {
      readonly kind: "transition";
      readonly from: EventStatus;
      readonly to: EventStatus;
      readonly event: EventLifecycleEvent;
    }
  | { readonly kind: "illegal"; readonly from: EventStatus; readonly to: EventStatus };

export function deriveEventLifecycle(status: EventStatus): EventLifecycle {
  return eventLifecycles[status];
}

export function eventStatusTransition(
  from: EventStatus,
  to: EventStatus,
): EventStatusTransitionResult {
  if (from === to) return { kind: "unchanged", status: from };

  for (const transition of eventStatusTransitions) {
    if (transition.from === from && transition.to === to) {
      return {
        kind: "transition",
        from: transition.from,
        to: transition.to,
        event: transition.event,
      };
    }
  }

  return { kind: "illegal", from, to };
}

export function isPublicEventStatus(status: EventStatus): boolean {
  return deriveEventLifecycle(status).isPublic;
}

export function isOpenStatus(status: EventStatus): boolean {
  return status === "open";
}

export function isWaitlistStatus(status: EventStatus): boolean {
  return status === "waitlist";
}

export function nextEventStatuses(status: "draft"): readonly PublishTarget[];
export function nextEventStatuses(status: EventStatus): readonly EventStatus[];
export function nextEventStatuses(status: EventStatus): readonly EventStatus[] {
  const statuses: EventStatus[] = [];

  for (const transition of eventStatusTransitions) {
    if (transition.from === status) statuses.push(transition.to);
  }

  return statuses;
}

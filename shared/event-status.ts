import type { Doc } from "@/convex/_generated/dataModel";

/** Stored Event lifecycle status, independent of the schedule and whether the Event is Full. */
export type EventStatus = Doc<"events">["status"];

/** Complete set of stored statuses for filters that can include Draft Events. */
export const EVENT_STATUSES = [
  "draft",
  "waitlist",
  "open",
  "closed",
] as const satisfies readonly EventStatus[];

/** Statuses with a Public page, including Closed Events. */
export const PUBLIC_EVENT_STATUSES = [
  "waitlist",
  "open",
  "closed",
] as const satisfies readonly EventStatus[];

/** Names for legal status changes that distinguish initial publication from later registration changes. */
export type EventLifecycleEvent =
  | "publish-to-waitlist"
  | "publish-open"
  | "open-registrations"
  | "close-registrations"
  | "reopen-registrations";

/** Status and visibility flags, with preview links available only for Draft Events. */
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

/** Statuses reachable when an Event first leaves Draft. */
export type PublishTarget = PublishTransition["to"];

/** Separates no-ops and rejected changes from legal changes carrying a lifecycle event. */
export type EventStatusTransitionResult =
  | { readonly kind: "unchanged"; readonly status: EventStatus }
  | {
      readonly kind: "transition";
      readonly from: EventStatus;
      readonly to: EventStatus;
      readonly event: EventLifecycleEvent;
    }
  | { readonly kind: "illegal"; readonly from: EventStatus; readonly to: EventStatus };

/** Derives Public page visibility and preview link availability from status alone. */
export function deriveEventLifecycle(status: EventStatus): EventLifecycle {
  return eventLifecycles[status];
}

/** Looks up a single legal status change, treating a request for the current status as unchanged. */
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

/** Checks for a Public page regardless of whether registration is available. */
export function isPublicEventStatus(status: EventStatus): boolean {
  return deriveEventLifecycle(status).isPublic;
}

/** Checks for Open status without testing whether the Event has free places. */
export function isOpenStatus(status: EventStatus): boolean {
  return status === "open";
}

/** Checks for Waitlist status only, excluding Open Events that allow Waitlist Entries because they are Full. */
export function isWaitlistStatus(status: EventStatus): boolean {
  return status === "waitlist";
}

/** Lists statuses reachable in one change, excluding the current status. */
export function nextEventStatuses(status: "draft"): readonly PublishTarget[];
export function nextEventStatuses(status: EventStatus): readonly EventStatus[];
export function nextEventStatuses(status: EventStatus): readonly EventStatus[] {
  const statuses: EventStatus[] = [];

  for (const transition of eventStatusTransitions) {
    if (transition.from === status) statuses.push(transition.to);
  }

  return statuses;
}

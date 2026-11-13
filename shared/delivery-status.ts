import type { Doc } from "@/convex/_generated/dataModel";

export type DeliveryStatus = Doc<"emailDeliveries">["status"];

export type DeliveryEvent = Exclude<DeliveryStatus, "pending">;

export const DELIVERY_STATUSES = [
  "pending",
  "queued",
  "sent",
  "delivered",
  "bounced",
  "complained",
  "failed",
] as const satisfies readonly DeliveryStatus[];

export const PROBLEM_DELIVERY_STATUSES = [
  "bounced",
  "complained",
  "failed",
] as const satisfies readonly DeliveryStatus[];

const terminalStatuses = new Set<DeliveryStatus>(PROBLEM_DELIVERY_STATUSES);

const DELIVERY_TRANSITIONS: Record<
  DeliveryStatus,
  Partial<Record<DeliveryEvent, DeliveryStatus>>
> = {
  pending: {
    queued: "queued",
    sent: "sent",
    delivered: "delivered",
    bounced: "bounced",
    complained: "complained",
    failed: "failed",
  },
  queued: {
    sent: "sent",
    delivered: "delivered",
    bounced: "bounced",
    complained: "complained",
    failed: "failed",
  },
  sent: {
    delivered: "delivered",
    bounced: "bounced",
    complained: "complained",
    failed: "failed",
  },
  delivered: {
    bounced: "bounced",
    complained: "complained",
    failed: "failed",
  },
  bounced: {},
  complained: {},
  failed: {},
};

export function nextDeliveryStatus(
  current: DeliveryStatus,
  event: DeliveryEvent,
): DeliveryStatus | null {
  return DELIVERY_TRANSITIONS[current][event] ?? null;
}

export function isTerminalDeliveryStatus(status: DeliveryStatus): boolean {
  return terminalStatuses.has(status);
}

export function isProblemDeliveryStatus(status: DeliveryStatus): boolean {
  return isTerminalDeliveryStatus(status);
}

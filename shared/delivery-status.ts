import type { Doc } from "@/convex/_generated/dataModel";
import { defineStatusMachine } from "@/shared/status-machine";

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
  "suppressed",
] as const satisfies readonly DeliveryStatus[];

export const PROBLEM_DELIVERY_STATUSES = [
  "bounced",
  "complained",
  "failed",
  "suppressed",
] as const satisfies readonly DeliveryStatus[];

const deliveryMachine = defineStatusMachine<DeliveryStatus, DeliveryEvent>({
  pending: {
    queued: "queued",
    sent: "sent",
    delivered: "delivered",
    bounced: "bounced",
    complained: "complained",
    failed: "failed",
    suppressed: "suppressed",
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
  suppressed: {},
});

export const nextDeliveryStatus = deliveryMachine.next;

export function isTerminalDeliveryStatus(status: DeliveryStatus): boolean {
  return deliveryMachine.isTerminal(status);
}

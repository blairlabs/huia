import type { Doc } from "@/convex/_generated/dataModel";
import { defineStatusMachine } from "@/shared/status-machine";

/** The persisted delivery state of one personalised Campaign email. */
export type DeliveryStatus = Doc<"emailDeliveries">["status"];

/** An update that can advance a Campaign email beyond its initial pending state. */
export type DeliveryEvent = Exclude<DeliveryStatus, "pending">;

/** The full list used to filter Campaign recipients by delivery status. */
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

/** The delivery statuses counted as problems in Campaign summaries, including suppressed sends. */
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

/** Returns the next delivery status, or `null` when the event would not advance the current state. */
export const nextDeliveryStatus = deliveryMachine.next;

/** Checks for a state that accepts no further updates, which does not include `delivered`. */
export function isTerminalDeliveryStatus(status: DeliveryStatus): boolean {
  return deliveryMachine.isTerminal(status);
}

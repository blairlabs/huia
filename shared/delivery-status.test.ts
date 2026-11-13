import { describe, expect, it } from "vitest";
import {
  DELIVERY_STATUSES,
  isProblemDeliveryStatus,
  isTerminalDeliveryStatus,
  nextDeliveryStatus,
  type DeliveryEvent,
  type DeliveryStatus,
} from "./delivery-status";

const EVENTS: readonly DeliveryEvent[] = [
  "queued",
  "sent",
  "delivered",
  "bounced",
  "complained",
  "failed",
];

const RANK: Record<DeliveryStatus, number> = {
  pending: 0,
  queued: 1,
  sent: 2,
  delivered: 3,
  bounced: 4,
  complained: 4,
  failed: 4,
};

describe("nextDeliveryStatus", () => {
  it("allows every forward transition and rejects every other move", () => {
    for (const current of DELIVERY_STATUSES) {
      for (const event of EVENTS) {
        const expected = RANK[event] > RANK[current] ? event : null;

        expect(nextDeliveryStatus(current, event)).toBe(expected);
      }
    }
  });

  it("treats bounced, complained and failed as terminal", () => {
    for (const status of DELIVERY_STATUSES) {
      const terminal = status === "bounced" || status === "complained" || status === "failed";

      expect(isTerminalDeliveryStatus(status)).toBe(terminal);
      expect(isProblemDeliveryStatus(status)).toBe(terminal);
    }
  });

  it("has no move out of a terminal state", () => {
    for (const current of ["bounced", "complained", "failed"] as const) {
      for (const event of EVENTS) {
        expect(nextDeliveryStatus(current, event)).toBeNull();
      }
    }
  });
});

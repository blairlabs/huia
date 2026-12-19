import { describe, expect, it } from "vite-plus/test";
import {
  DELIVERY_STATUSES,
  isTerminalDeliveryStatus,
  nextDeliveryStatus,
} from "@/shared/delivery-status";
import type { DeliveryEvent, DeliveryStatus } from "@/shared/delivery-status";

const EVENTS: readonly DeliveryEvent[] = [
  "queued",
  "sent",
  "delivered",
  "bounced",
  "complained",
  "failed",
  "suppressed",
];

const RANK: Record<DeliveryStatus, number> = {
  pending: 0,
  queued: 1,
  sent: 2,
  delivered: 3,
  bounced: 4,
  complained: 4,
  failed: 4,
  suppressed: 4,
};

function expectedNext(current: DeliveryStatus, event: DeliveryEvent): DeliveryStatus | null {
  if (event === "suppressed") return current === "pending" ? event : null;

  return RANK[event] > RANK[current] ? event : null;
}

describe("nextDeliveryStatus", () => {
  it("allows every forward transition and rejects every other move", () => {
    for (const current of DELIVERY_STATUSES) {
      for (const event of EVENTS) {
        expect(nextDeliveryStatus(current, event)).toBe(expectedNext(current, event));
      }
    }
  });

  it("treats bounced, complained, failed and suppressed as terminal", () => {
    const terminalStatuses: ReadonlySet<DeliveryStatus> = new Set([
      "bounced",
      "complained",
      "failed",
      "suppressed",
    ]);

    for (const status of DELIVERY_STATUSES) {
      expect(isTerminalDeliveryStatus(status)).toBe(terminalStatuses.has(status));
    }
  });

  it("has no move out of a terminal state", () => {
    for (const current of ["bounced", "complained", "failed", "suppressed"] as const) {
      for (const event of EVENTS) {
        expect(nextDeliveryStatus(current, event)).toBeNull();
      }
    }
  });
});

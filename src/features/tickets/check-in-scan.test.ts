import { describe, expect, it } from "vite-plus/test";
import {
  finishCheckInScan,
  initialCheckInScan,
  observeCheckIn,
} from "@/features/tickets/check-in-scan";

describe("check-in scan", () => {
  it("shows a ticket that was already checked in without replaying the scan", () => {
    expect(initialCheckInScan(1_000).scanning).toBe(false);
  });

  it("plays the scan when the ticket is checked in while open", () => {
    const scan = observeCheckIn(initialCheckInScan(null), 1_000);

    expect(scan.scanning).toBe(true);
    expect(finishCheckInScan(scan).scanning).toBe(false);
  });

  it("brings back a fresh QR code after an undo and scans again on the next check-in", () => {
    const loadedCheckedIn = initialCheckInScan(1_000);
    const undone = observeCheckIn(loadedCheckedIn, null);
    const checkedInAgain = observeCheckIn(undone, 2_000);

    expect(undone.qrGeneration).toBe(loadedCheckedIn.qrGeneration + 1);
    expect(checkedInAgain.scanning).toBe(true);
  });

  it("ignores repeated reports of the same state", () => {
    const scan = initialCheckInScan(null);

    expect(observeCheckIn(scan, null)).toBe(scan);
  });
});

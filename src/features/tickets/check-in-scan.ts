/**
 * The Ticket check-in display state; `qrGeneration` increments when `checkedInAt` transitions from
 * a timestamp to `null` so the Rolling QR code remounts.
 */
export type CheckInScan = {
  readonly checkedInAt: number | null;
  readonly scanning: boolean;
  readonly qrGeneration: number;
};

/** Duration in milliseconds that a Ticket's check-in scan animation plays before settling. */
export const CHECK_IN_SCAN_MS = 1_000;

/**
 * Creates the check-in display state for a loaded Ticket without replaying the scan when already
 * checked in.
 */
export function initialCheckInScan(checkedInAt: number | null): CheckInScan {
  return { checkedInAt, scanning: false, qrGeneration: 0 };
}

/**
 * Updates the check-in display state when `checkedInAt` changes: starts the scan on a `null` to
 * timestamp transition, resets scanning and bumps `qrGeneration` on a timestamp to `null`
 * transition, and returns the same state when unchanged.
 */
export function observeCheckIn(scan: CheckInScan, checkedInAt: number | null): CheckInScan {
  if (scan.checkedInAt === checkedInAt) return scan;

  if (checkedInAt === null) {
    return { checkedInAt, scanning: false, qrGeneration: scan.qrGeneration + 1 };
  }

  return { ...scan, checkedInAt, scanning: scan.checkedInAt === null };
}

/** Stops the check-in scan animation, returning the same state when it is not scanning. */
export function finishCheckInScan(scan: CheckInScan): CheckInScan {
  return scan.scanning ? { ...scan, scanning: false } : scan;
}

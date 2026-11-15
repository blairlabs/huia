export type CheckInScan = {
  readonly checkedInAt: number | null;
  readonly scanning: boolean;
  readonly qrGeneration: number;
};

export const CHECK_IN_SCAN_MS = 1_000;

export function initialCheckInScan(checkedInAt: number | null): CheckInScan {
  return { checkedInAt, scanning: false, qrGeneration: 0 };
}

export function observeCheckIn(scan: CheckInScan, checkedInAt: number | null): CheckInScan {
  if (scan.checkedInAt === checkedInAt) return scan;

  if (checkedInAt === null) {
    return { checkedInAt, scanning: false, qrGeneration: scan.qrGeneration + 1 };
  }

  return { ...scan, checkedInAt, scanning: scan.checkedInAt === null };
}

export function finishCheckInScan(scan: CheckInScan): CheckInScan {
  return scan.scanning ? { ...scan, scanning: false } : scan;
}

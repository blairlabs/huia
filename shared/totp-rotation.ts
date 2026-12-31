/** Rolling QR code TOTP rotation interval in milliseconds. */
export const TOTP_STEP_MS = 30_000;

/** Rotations before and after the current one whose Rolling QR code a scan still accepts. */
export const TOTP_TOLERANCE_STEPS = 1;

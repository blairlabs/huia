import { TOTP_STEP_MS, TOTP_TOLERANCE_STEPS } from "@/shared/totp-rotation";
import { constantTimeStringEqual } from "@/shared/constant-time-string-equal";

export { TOTP_STEP_MS } from "@/shared/totp-rotation";

const TOTP_DIGITS = 8;
const TOTP_MODULO = 10 ** TOTP_DIGITS;
const SHA1_LAST_BYTE = 19;

/** Return the Unix epoch timestamp in milliseconds when the current Rolling QR code TOTP window ends. */
export function totpExpiresAt(now: number): number {
  return (Math.floor(now / TOTP_STEP_MS) + 1) * TOTP_STEP_MS;
}

async function hotp(secret: string, counter: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );

  const message = new ArrayBuffer(8);
  const view = new DataView(message);
  view.setUint32(0, Math.floor(counter / 0x100000000));
  view.setUint32(4, counter >>> 0);

  const digest = new DataView(await crypto.subtle.sign("HMAC", key, message));
  const offset = digest.getUint8(SHA1_LAST_BYTE) & 0x0f;
  const binary = digest.getUint32(offset) & 0x7fffffff;

  return String(binary % TOTP_MODULO).padStart(TOTP_DIGITS, "0");
}

/** Compute the 8-digit HMAC-SHA1 TOTP code for `secret` at Unix epoch time `now` in milliseconds. */
export async function generateTotp(secret: string, now: number): Promise<string> {
  return await hotp(secret, Math.floor(now / TOTP_STEP_MS));
}

/** Verify an 8-digit TOTP code against `secret` within ±1 `TOTP_STEP_MS` step of `now` (milliseconds). */
export async function verifyTotp(secret: string, otp: string, now: number): Promise<boolean> {
  if (!/^\d{8}$/.test(otp)) return false;

  const currentCounter = Math.floor(now / TOTP_STEP_MS);

  for (let offset = -TOTP_TOLERANCE_STEPS; offset <= TOTP_TOLERANCE_STEPS; offset += 1) {
    const expected = await hotp(secret, currentCounter + offset);

    if (constantTimeStringEqual(otp, expected)) return true;
  }

  return false;
}

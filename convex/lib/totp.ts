import { Data, Result } from "effect";
import { TOTP_STEP_MS } from "@/convex/lib/totpConstants";

export { TOTP_STEP_MS } from "@/convex/lib/totpConstants";

const TOTP_DIGITS = 8;
const TOTP_MODULO = 10 ** TOTP_DIGITS;
const TOTP_TOLERANCE_STEPS = 1;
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

  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const offset = digest[SHA1_LAST_BYTE] & 0x0f;

  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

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

    if (expected === otp) return true;
  }

  return false;
}

/** Ticket ID and 8-digit TOTP code read from a Rolling QR code payload. */
export type RollingTicketPayload = { ticketId: string; otp: string };

/** Failure returned when a scanned string is not an `events-ticket:v1:<ticketId>:<otp>` Rolling QR code payload. */
export class RollingTicketPayloadError extends Data.TaggedError("RollingTicketPayloadError")<{
  readonly operation: "parseRollingTicketPayload";
  readonly reason: "MalformedPayload";
  readonly message: string;
}> {}

/**
 * Parse an `events-ticket:v1:<ticketId>:<otp>` Rolling QR code payload.
 *
 * @returns The Ticket ID and code, or `RollingTicketPayloadError` when the payload has another prefix or version, no Ticket ID, a code that is not 8 digits, or extra parts.
 */
export function parseRollingTicketPayload(
  payload: string,
): Result.Result<RollingTicketPayload, RollingTicketPayloadError> {
  const [prefix, version, ticketId, otp, extra] = payload.trim().split(":");

  if (
    prefix !== "events-ticket" ||
    version !== "v1" ||
    !ticketId ||
    otp === undefined ||
    !/^\d{8}$/.test(otp) ||
    extra !== undefined
  ) {
    return Result.fail(
      new RollingTicketPayloadError({
        operation: "parseRollingTicketPayload",
        reason: "MalformedPayload",
        message: "The scanned code is not a Rolling QR code. Scan the QR code on the Ticket page.",
      }),
    );
  }

  return Result.succeed({ ticketId, otp });
}

/** Format a Ticket ID and 8-digit TOTP code into an `events-ticket:v1:` Rolling QR code payload string. */
export function rollingTicketPayload(ticketId: string, otp: string): string {
  return `events-ticket:v1:${ticketId}:${otp}`;
}

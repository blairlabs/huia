import * as Data from "effect/Data";
import * as Result from "effect/Result";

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
        message: "The scanned code is not a Rolling QR code.",
      }),
    );
  }

  return Result.succeed({ ticketId, otp });
}

/** Format a Ticket ID and 8-digit TOTP code into an `events-ticket:v1:` Rolling QR code payload string. */
export function rollingTicketPayload(ticketId: string, otp: string): string {
  return `events-ticket:v1:${ticketId}:${otp}`;
}

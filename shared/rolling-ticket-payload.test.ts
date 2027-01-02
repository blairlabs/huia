import * as Result from "effect/Result";
import { expect, test } from "vite-plus/test";
import {
  RollingTicketPayloadError,
  parseRollingTicketPayload,
  rollingTicketPayload,
} from "@/shared/rolling-ticket-payload";

test("a Rolling QR code payload gives back its Ticket ID and code", () => {
  expect(parseRollingTicketPayload(` ${rollingTicketPayload("ticket123", "01234567")} `)).toEqual(
    Result.succeed({ ticketId: "ticket123", otp: "01234567" }),
  );
});

test("a string that is not a Rolling QR code payload is a typed error", () => {
  for (const payload of [
    "",
    "https://example.com/ticket",
    "events-ticket:v2:ticket123:01234567",
    "events-ticket:v1::01234567",
    "events-ticket:v1:ticket123",
    "events-ticket:v1:ticket123:1234567",
    "events-ticket:v1:ticket123:01234567:extra",
  ]) {
    const parsed = parseRollingTicketPayload(payload);
    const failure = Result.isFailure(parsed) ? parsed.failure : null;

    expect(failure).toBeInstanceOf(RollingTicketPayloadError);
    expect(failure).toMatchObject({
      operation: "parseRollingTicketPayload",
      reason: "MalformedPayload",
    });
  }
});

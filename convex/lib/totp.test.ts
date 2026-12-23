import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  RollingTicketPayloadError,
  generateTotp,
  parseRollingTicketPayload,
  rollingTicketPayload,
} from "@/convex/lib/totp";

test("generateTotp matches the RFC 6238 SHA-1 test vectors", async () => {
  const vectors: [seconds: number, code: string][] = [
    [59, "94287082"],
    [1_111_111_109, "07081804"],
    [1_111_111_111, "14050471"],
    [1_234_567_890, "89005924"],
    [2_000_000_000, "69279037"],
    [20_000_000_000, "65353130"],
  ];

  for (const [seconds, code] of vectors) {
    await expect(generateTotp("12345678901234567890", seconds * 1000)).resolves.toBe(code);
  }
});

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

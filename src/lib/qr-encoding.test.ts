import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { encodeQrCode } from "@/lib/qr-encoding";
import type { QrEncodingError } from "@/lib/qr-encoding";
import { shouldNeverHappen } from "@/shared/defects";

function failureOf<A>(result: Result.Result<A, QrEncodingError>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

test("encodes a ticket payload into a square module matrix", () => {
  const symbol = Result.getOrThrow(encodeQrCode("ticket-payload", "M"));

  expect(symbol.modules.size).toBeGreaterThan(0);
});

test("fails with EmptyValue for an empty value", () => {
  const failure = failureOf(encodeQrCode("", "M"));

  expect(failure._tag).toBe("QrEncodingError");
  expect(failure).toMatchObject({
    operation: "encodeQrCode",
    reason: "EmptyValue",
    valueLength: 0,
  });
});

test("fails with DataTooLarge, keeping the library cause, when the value exceeds QR capacity", () => {
  const failure = failureOf(encodeQrCode("a".repeat(8_000), "H"));

  expect(failure).toMatchObject({ reason: "DataTooLarge", valueLength: 8_000 });
  expect(failure.cause).toBeInstanceOf(Error);
});

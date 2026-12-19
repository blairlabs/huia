import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  QrDecoderError,
  applyWorkerResponse,
  describeWorkerError,
} from "@/features/check-in/qr-decoder-protocol";
import type { PendingQrScan, QrDetectOutcome } from "@/features/check-in/qr-decoder-protocol";
import { shouldNeverHappen } from "@/shared/defects";

function pending(ids: number[]) {
  const settled = new Map<number, QrDetectOutcome>();
  const scans = new Map<number, PendingQrScan>();

  for (const id of ids) scans.set(id, { resolve: (outcome) => settled.set(id, outcome) });

  return { scans, settled };
}

function failureOf(outcome: QrDetectOutcome | undefined) {
  if (!outcome) return shouldNeverHappen("Expected the scan to be settled");

  return Result.match(outcome, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (error) => error,
  });
}

test("a decode result settles only its own request id with the decoded value", () => {
  const { scans, settled } = pending([1, 2]);

  const decoderFailure = applyWorkerResponse(scans, {
    type: "decode-result",
    id: 2,
    value: "ticket-payload",
  });

  expect(decoderFailure).toBeNull();
  expect(Result.getOrThrow(settled.get(2) ?? shouldNeverHappen("scan 2 unsettled"))).toBe(
    "ticket-payload",
  );
  expect(settled.has(1)).toBe(false);
  expect([...scans.keys()]).toEqual([1]);
});

test("a decode failure settles its request id with a typed DecodeFailed carrying the worker's error details", () => {
  const { scans, settled } = pending([7]);
  const error = { name: "RuntimeError", message: "memory access out of bounds" };

  applyWorkerResponse(scans, { type: "decode-failed", id: 7, error });
  const failure = failureOf(settled.get(7));

  expect(failure).toBeInstanceOf(QrDecoderError);
  expect(failure._tag).toBe("QrDecoderError");
  expect(failure).toMatchObject({
    operation: "decodeFrame",
    decoder: "worker",
    reason: "DecodeFailed",
    cause: error,
  });
});

test("a response for an unknown request id is ignored", () => {
  const { scans, settled } = pending([1]);

  expect(applyWorkerResponse(scans, { type: "decode-result", id: 99, value: null })).toBeNull();
  expect(settled.size).toBe(0);
  expect([...scans.keys()]).toEqual([1]);
});

test("a decoder-error response returns a classified failure and leaves pending scans for the caller to settle", () => {
  const { scans, settled } = pending([1]);
  const error = { name: "TypeError", message: "Failed to fetch wasm" };

  const initialization = applyWorkerResponse(scans, {
    type: "decoder-error",
    reason: "InitializationFailed",
    error,
  });

  const repeated = applyWorkerResponse(scans, {
    type: "decoder-error",
    reason: "DecodeFailed",
    error,
  });

  expect(initialization).toMatchObject({
    operation: "initializeDecoder",
    decoder: "worker",
    reason: "InitializationFailed",
    cause: error,
  });
  expect(repeated).toMatchObject({ operation: "decodeFrame", reason: "DecodeFailed" });
  expect(settled.size).toBe(0);
});

test("describeWorkerError keeps an error's name and message and does not echo other thrown values", () => {
  expect(describeWorkerError(new RangeError("bad size"))).toEqual({
    name: "RangeError",
    message: "bad size",
  });
  expect(describeWorkerError({ secret: "payload" })).toEqual({
    name: "UnknownError",
    message: "A non-error value was thrown",
  });
});

test("a worker message outside the protocol is a defect that propagates", () => {
  const { scans } = pending([1]);

  // @ts-expect-error -- Simulate a malformed worker message that escaped the protocol union.
  expect(() => applyWorkerResponse(scans, { type: "unexpected" })).toThrow("Unhandled union case");
});

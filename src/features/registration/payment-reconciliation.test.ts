import { Effect } from "effect";
import { expect, test } from "vite-plus/test";
import {
  PaymentReconciliationError,
  requestPaymentReconciliation,
} from "@/features/registration/payment-reconciliation";

test("fails with a typed error carrying the rejection cause", async () => {
  const cause = new Error("network unavailable");

  const failure = await Effect.runPromise(
    Effect.flip(requestPaymentReconciliation(async () => await Promise.reject(cause))),
  );

  expect(failure).toBeInstanceOf(PaymentReconciliationError);
  expect(failure).toMatchObject({ operation: "requestPaymentReconciliation", cause });
});

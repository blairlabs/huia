import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  PaymentReconciliationError,
  requestPaymentReconciliation,
} from "@/features/registration/payment-reconciliation";

it.effect("fails with a typed error carrying the rejection cause", () =>
  Effect.gen(function* () {
    const cause = new Error("network unavailable");

    const failure = yield* Effect.flip(
      requestPaymentReconciliation(async () => await Promise.reject(cause)),
    );

    expect(failure).toBeInstanceOf(PaymentReconciliationError);
    expect(failure).toMatchObject({ operation: "requestPaymentReconciliation", cause });
  }),
);

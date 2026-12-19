import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import {
  createFirstFailureReporter,
  requestPaymentReconciliation,
} from "@/features/registration/payment-reconciliation";
import type { PaymentReconciliationError } from "@/features/registration/payment-reconciliation";
import { shouldNeverHappen } from "@/shared/defects";

function failureOf<A>(result: Result.Result<A, PaymentReconciliationError>) {
  return Result.match(result, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

test("returns the reconciled outcome when the request succeeds", async () => {
  const result = await requestPaymentReconciliation(() => Promise.resolve("completed"));

  expect(Result.getOrThrow(result)).toBe("completed");
});

test("returns a typed failure carrying the rejection cause", async () => {
  const cause = new Error("network unavailable");
  const failure = failureOf(await requestPaymentReconciliation(() => Promise.reject(cause)));

  expect(failure._tag).toBe("PaymentReconciliationError");
  expect(failure).toMatchObject({ operation: "requestPaymentReconciliation", cause });
});

test("a polling window reports only its first failure cause", async () => {
  const reported: unknown[] = [];
  const reportFirstFailure = createFirstFailureReporter((cause) => reported.push(cause));
  const first = new Error("first outage");
  const second = new Error("second outage");

  reportFirstFailure(failureOf(await requestPaymentReconciliation(() => Promise.reject(first))));
  reportFirstFailure(failureOf(await requestPaymentReconciliation(() => Promise.reject(second))));

  expect(reported).toEqual([first]);
});

test("a new polling window reports its own first failure", async () => {
  const reported: unknown[] = [];
  const cause = new Error("outage");
  const failure = failureOf(await requestPaymentReconciliation(() => Promise.reject(cause)));

  createFirstFailureReporter((reportedCause) => reported.push(reportedCause))(failure);
  createFirstFailureReporter((reportedCause) => reported.push(reportedCause))(failure);

  expect(reported).toEqual([cause, cause]);
});

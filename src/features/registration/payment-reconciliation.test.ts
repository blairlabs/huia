import { Effect, Exit, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { expect, test, vi } from "vite-plus/test";
import {
  PaymentReconciliationError,
  pollPaymentReconciliation,
  requestPaymentReconciliation,
} from "@/features/registration/payment-reconciliation";

type Outcome = Effect.Success<ReturnType<typeof requestPaymentReconciliation>>;

const MINUTE = 60_000;

class FakePage extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";

  become(visibilityState: DocumentVisibilityState) {
    this.visibilityState = visibilityState;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

function startPolling(reconcile: () => Promise<Outcome>, page = new FakePage()) {
  const controller = new AbortController();

  const polling = {
    page,
    controller,
    reconcile: vi.fn<() => Promise<Outcome>>(reconcile),
    onReconciled: vi.fn<(outcome: Outcome) => void>(),
    onFirstFailure: vi.fn<(failure: { cause: unknown }) => void>(),
    onFinished: vi.fn<() => void>(),
  };

  return Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(
      pollPaymentReconciliation({ ...polling, signal: controller.signal }),
    );

    yield* settle;

    return { ...polling, fiber };
  });
}

/** Lets promises that have already resolved reach the program. */
const settle = Effect.promise(
  async () =>
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    }),
);

const advance = (ms: number) => TestClock.adjust(ms).pipe(Effect.andThen(settle));

async function runWithTestClock(program: Effect.Effect<void>) {
  await Effect.runPromise(program.pipe(Effect.provide(TestClock.layer())));
}

test("returns the reconciled outcome when the request succeeds", async () => {
  expect(
    await Effect.runPromise(requestPaymentReconciliation(() => Promise.resolve("completed"))),
  ).toBe("completed");
});

test("fails with a typed error carrying the rejection cause", async () => {
  const cause = new Error("network unavailable");

  const failure = await Effect.runPromise(
    Effect.flip(requestPaymentReconciliation(async () => await Promise.reject(cause))),
  );

  expect(failure).toBeInstanceOf(PaymentReconciliationError);
  expect(failure).toMatchObject({ operation: "requestPaymentReconciliation", cause });
});

test("checks at once and then every 15 seconds, passing on each outcome", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const outcomes: Outcome[] = ["pending", "refunded"];
      const polling = yield* startPolling(() => Promise.resolve(outcomes.shift() ?? "pending"));

      expect(polling.onReconciled.mock.calls).toEqual([["pending"]]);

      yield* advance(14_999);
      expect(polling.reconcile).toHaveBeenCalledOnce();

      yield* advance(1);
      expect(polling.onReconciled.mock.calls).toEqual([["pending"], ["refunded"]]);
    }),
  );
});

test("checks nothing while hidden, then at once on return without moving the interval", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const polling = yield* startPolling(() => Promise.resolve("pending"));

      polling.page.become("hidden");
      yield* advance(35_000);
      expect(polling.reconcile).toHaveBeenCalledOnce();

      polling.page.become("visible");
      yield* settle;
      expect(polling.reconcile).toHaveBeenCalledTimes(2);

      yield* advance(10_000);
      expect(polling.reconcile).toHaveBeenCalledTimes(3);

      polling.page.become("hidden");
      polling.page.become("visible");
      yield* settle;
      expect(polling.reconcile).toHaveBeenCalledTimes(4);
    }),
  );
});

test("finishes after five minutes and checks no more", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const polling = yield* startPolling(() => Promise.resolve("pending"));

      yield* advance(5 * MINUTE - 1);
      expect(polling.reconcile).toHaveBeenCalledTimes(20);
      expect(polling.onFinished).not.toHaveBeenCalled();

      yield* advance(1);
      expect(polling.onFinished).toHaveBeenCalledOnce();
      expect(yield* Fiber.await(polling.fiber)).toEqual(Exit.void);

      polling.page.become("visible");
      yield* advance(MINUTE);
      expect(polling.reconcile).toHaveBeenCalledTimes(20);
      expect(polling.onFinished).toHaveBeenCalledOnce();
    }),
  );
});

test("a page hidden past the five minutes finishes on return without checking", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const polling = yield* startPolling(() => Promise.resolve("pending"));

      polling.page.become("hidden");
      yield* advance(6 * MINUTE);
      expect(polling.onFinished).not.toHaveBeenCalled();

      polling.page.become("visible");
      yield* settle;
      expect(polling.onFinished).toHaveBeenCalledOnce();
      expect(polling.reconcile).toHaveBeenCalledOnce();
    }),
  );
});

test("a hanging request delays neither later checks nor the finish, and its late answer counts", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const hanging = Promise.withResolvers<Outcome>();
      const polling = yield* startPolling(async () => await hanging.promise);

      yield* advance(5 * MINUTE);
      expect(polling.reconcile).toHaveBeenCalledTimes(20);
      expect(polling.onFinished).toHaveBeenCalledOnce();
      expect(polling.onReconciled).not.toHaveBeenCalled();

      hanging.resolve("refunded");
      yield* settle;
      expect(polling.onReconciled).toHaveBeenCalledWith("refunded");
      expect(yield* Fiber.await(polling.fiber)).toEqual(Exit.void);
    }),
  );
});

test("keeps checking through an outage and passes on only its first failure", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const answers = [
        async () => await Promise.reject(new Error("first outage")),
        async () => await Promise.reject(new Error("second outage")),
      ];

      const polling = yield* startPolling(
        async () => await (answers.shift()?.() ?? Promise.resolve("failed" as const)),
      );

      yield* advance(30_000);
      expect(polling.onFirstFailure).toHaveBeenCalledOnce();
      expect(polling.onFirstFailure.mock.calls[0][0].cause).toEqual(new Error("first outage"));
      expect(polling.onReconciled.mock.calls).toEqual([["failed"]]);
    }),
  );
});

test("aborting stops the checks and drops an answer still on its way", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const inFlight = Promise.withResolvers<Outcome>();
      const polling = yield* startPolling(async () => await inFlight.promise);

      inFlight.resolve("failed");
      polling.controller.abort();
      expect(yield* Fiber.await(polling.fiber)).toEqual(Exit.void);

      polling.page.become("visible");
      yield* advance(6 * MINUTE);
      expect(polling.reconcile).toHaveBeenCalledOnce();
      expect(polling.onReconciled).not.toHaveBeenCalled();
      expect(polling.onFinished).not.toHaveBeenCalled();
    }),
  );
});

test("a callback that throws ends the polling with the defect", async () => {
  await runWithTestClock(
    Effect.gen(function* () {
      const defect = new Error("broken reducer");

      const exit = yield* pollPaymentReconciliation({
        reconcile: () => Promise.resolve("pending"),
        onReconciled: () => {
          throw defect;
        },
        onFirstFailure: () => {},
        onFinished: () => {},
        page: new FakePage(),
        signal: new AbortController().signal,
      }).pipe(Effect.exit);

      expect(exit).toEqual(Exit.die(defect));
    }),
  );
});

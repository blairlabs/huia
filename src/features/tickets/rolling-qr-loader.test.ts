import { Effect, Exit, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { expect, test, vi } from "vite-plus/test";
import { refreshRollingQr } from "@/features/tickets/rolling-qr-loader";
import type { RollingQrState } from "@/features/tickets/rolling-qr";
import { QR_REFRESH_BUFFER_MS, QR_RETRY_DELAY_MS } from "@/features/tickets/rolling-qr";

type Payload = { payload: string | null; expiresAt: number | null; serverTime: number };

function payloadExpiringIn(payload: string, ms: number): Payload {
  return { payload, expiresAt: 10_000 + ms, serverTime: 10_000 };
}

function eventually(assertion: () => void): Effect.Effect<void> {
  return Effect.promise(async () => {
    await vi.waitFor(assertion);
  });
}

function runRefresh(
  answers: (() => Promise<Payload>)[],
  program: (
    states: RollingQrState[],
    loads: ReturnType<typeof vi.fn<() => Promise<Payload>>>,
    controller: AbortController,
    fiber: Fiber.Fiber<void>,
  ) => Effect.Effect<void>,
) {
  const states: RollingQrState[] = [];
  const controller = new AbortController();

  const loads = vi.fn<() => Promise<Payload>>(async () => {
    const answer = answers.shift();

    return answer ? await answer() : await new Promise<Payload>(() => {});
  });

  return Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        refreshRollingQr(loads, (state) => states.push(state), controller.signal),
      );

      yield* program(states, loads, controller, fiber);
    }).pipe(Effect.provide(TestClock.layer())),
  );
}

test("shows each payload and loads the next one after its refresh delay", async () => {
  await runRefresh(
    [
      () => Promise.resolve(payloadExpiringIn("first", 2_000)),
      () => Promise.resolve(payloadExpiringIn("second", 2_000)),
    ],
    (states, loads) =>
      Effect.gen(function* () {
        yield* eventually(() => expect(states).toEqual([{ kind: "ready", payload: "first" }]));

        yield* TestClock.adjust(2_000 + QR_REFRESH_BUFFER_MS - 1);
        expect(loads).toHaveBeenCalledOnce();

        yield* TestClock.adjust(1);
        yield* eventually(() =>
          expect(states.at(-1)).toEqual({ kind: "ready", payload: "second" }),
        );
        expect(loads).toHaveBeenCalledTimes(2);
      }),
  );
});

test("a rejected load shows retrying and loads again after the retry delay", async () => {
  await runRefresh(
    [
      async () => await Promise.reject(new Error("network unavailable")),
      () => Promise.resolve(payloadExpiringIn("recovered", 2_000)),
    ],
    (states, loads) =>
      Effect.gen(function* () {
        yield* eventually(() => expect(states).toEqual([{ kind: "refresh-error-retrying" }]));

        yield* TestClock.adjust(QR_RETRY_DELAY_MS - 1);
        expect(loads).toHaveBeenCalledOnce();

        yield* TestClock.adjust(1);
        yield* eventually(() =>
          expect(states.at(-1)).toEqual({ kind: "ready", payload: "recovered" }),
        );
        expect(loads).toHaveBeenCalledTimes(2);
      }),
  );
});

test("aborting completes the program and stops loading", async () => {
  await runRefresh(
    [() => Promise.resolve(payloadExpiringIn("first", 2_000))],
    (states, loads, controller, fiber) =>
      Effect.gen(function* () {
        yield* eventually(() => expect(states).toHaveLength(1));
        controller.abort();

        expect(yield* Fiber.await(fiber)).toEqual(Exit.void);

        yield* TestClock.adjust(60_000);
        expect(loads).toHaveBeenCalledOnce();
        expect(states).toEqual([{ kind: "ready", payload: "first" }]);
      }),
  );
});

test("a load that resolves after aborting shows no state", async () => {
  const pending = Promise.withResolvers<Payload>();

  await runRefresh([async () => await pending.promise], (states, loads, controller, fiber) =>
    Effect.gen(function* () {
      yield* eventually(() => expect(loads).toHaveBeenCalledOnce());
      pending.resolve(payloadExpiringIn("stale", 2_000));
      controller.abort();

      yield* Fiber.await(fiber);
      expect(states).toEqual([]);
    }),
  );
});

test("a payload that breaks the transition dies with the defect", async () => {
  const exit = await Effect.runPromise(
    refreshRollingQr(
      () =>
        Promise.resolve<Payload>({
          payload: "rolling-payload",
          // @ts-expect-error -- Simulate a malformed runtime payload that breaks the transition.
          expiresAt: Symbol("invalid"),
          serverTime: 0,
        }),
      () => {},
      new AbortController().signal,
    ).pipe(Effect.exit),
  );

  expect(Exit.hasDies(exit)).toBe(true);
});

test("an already aborted signal starts no load", async () => {
  const controller = new AbortController();
  const loads = vi.fn<() => Promise<Payload>>();

  controller.abort();

  await Effect.runPromise(refreshRollingQr(loads, () => {}, controller.signal));

  expect(loads).not.toHaveBeenCalled();
});

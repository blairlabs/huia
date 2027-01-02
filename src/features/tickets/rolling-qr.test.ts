import { expect, it, vi } from "@effect/vitest";
import { Effect, Exit, Fiber } from "effect";
import { TestClock } from "effect/testing";
import {
  QR_MINIMUM_REFRESH_DELAY_MS,
  QR_REFRESH_BUFFER_MS,
  QR_RETRY_DELAY_MS,
  refreshRollingQr,
} from "@/features/tickets/rolling-qr";
import type { RollingQrState } from "@/features/tickets/rolling-qr";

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

  return Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(
      refreshRollingQr(loads, (state) => states.push(state), controller.signal),
    );

    yield* program(states, loads, controller, fiber);
  });
}

it.effect("shows each payload and loads the next one after its refresh delay", () =>
  runRefresh(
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
  ),
);

it.effect("refreshes no sooner than the minimum delay", () =>
  runRefresh(
    [
      () => Promise.resolve(payloadExpiringIn("first", 0)),
      () => Promise.resolve(payloadExpiringIn("second", 2_000)),
    ],
    (states, loads) =>
      Effect.gen(function* () {
        yield* eventually(() => expect(states).toEqual([{ kind: "ready", payload: "first" }]));

        yield* TestClock.adjust(QR_MINIMUM_REFRESH_DELAY_MS - 1);
        expect(loads).toHaveBeenCalledOnce();

        yield* TestClock.adjust(1);
        yield* eventually(() =>
          expect(states.at(-1)).toEqual({ kind: "ready", payload: "second" }),
        );
        expect(loads).toHaveBeenCalledTimes(2);
      }),
  ),
);

it.effect("retries after the minimum delay when a payload is temporarily unavailable", () =>
  runRefresh(
    [
      () => Promise.resolve({ payload: null, expiresAt: null, serverTime: 10_000 }),
      () => Promise.resolve(payloadExpiringIn("ready-now", 2_000)),
    ],
    (states, loads) =>
      Effect.gen(function* () {
        yield* eventually(() => expect(states).toEqual([{ kind: "loading" }]));

        yield* TestClock.adjust(QR_MINIMUM_REFRESH_DELAY_MS - 1);
        expect(loads).toHaveBeenCalledOnce();

        yield* TestClock.adjust(1);
        yield* eventually(() =>
          expect(states.at(-1)).toEqual({ kind: "ready", payload: "ready-now" }),
        );
        expect(loads).toHaveBeenCalledTimes(2);
      }),
  ),
);

it.effect("a rejected load shows retrying and loads again after the retry delay", () =>
  runRefresh(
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
  ),
);

it.effect("aborting completes the program and stops loading", () =>
  runRefresh(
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
  ),
);

it.effect("a load that resolves after aborting shows no state", () =>
  Effect.gen(function* () {
    const pending = Promise.withResolvers<Payload>();

    yield* runRefresh([async () => await pending.promise], (states, loads, controller, fiber) =>
      Effect.gen(function* () {
        yield* eventually(() => expect(loads).toHaveBeenCalledOnce());
        pending.resolve(payloadExpiringIn("stale", 2_000));
        controller.abort();

        yield* Fiber.await(fiber);
        expect(states).toEqual([]);
      }),
    );
  }),
);

it.effect("a malformed payload dies with the defect", () =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(
      refreshRollingQr(
        () =>
          Promise.resolve<Payload>({
            payload: "rolling-payload",
            // @ts-expect-error -- Simulate a malformed runtime payload.
            expiresAt: Symbol("invalid"),
            serverTime: 0,
          }),
        () => {},
        yield* Effect.abortSignal,
      ),
    );

    expect(Exit.hasDies(exit)).toBe(true);
  }),
);

it.effect("an already aborted signal starts no load", () =>
  Effect.gen(function* () {
    const loads = vi.fn<() => Promise<Payload>>();

    yield* refreshRollingQr(loads, () => {}, AbortSignal.abort());

    expect(loads).not.toHaveBeenCalled();
  }),
);

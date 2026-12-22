import { expect, it } from "@effect/vitest";
import { Cause, Deferred, Effect, Fiber } from "effect";
import { memoizeSuccesses } from "@/features/badges/memoize-successes";

const startNow = Effect.forkChild({ startImmediately: true });

it.effect("concurrent callers share one load and later callers reuse its success", () =>
  Effect.gen(function* () {
    let loads = 0;
    const gate = yield* Deferred.make<void>();

    const load = memoizeSuccesses((key) =>
      Effect.sync(() => {
        loads += 1;
      }).pipe(Effect.andThen(Deferred.await(gate)), Effect.as(`${key}!`)),
    );

    const first = yield* startNow(load("a"));
    const second = yield* startNow(load("a"));
    yield* Deferred.succeed(gate, undefined);

    expect(yield* Fiber.join(first)).toBe("a!");
    expect(yield* Fiber.join(second)).toBe("a!");
    expect(yield* load("a")).toBe("a!");
    expect(loads).toBe(1);
  }),
);

it.effect("a defect reaches the caller and is evicted so the next call retries", () =>
  Effect.gen(function* () {
    const defect = new Error("loader bug");
    let loads = 0;

    const load = memoizeSuccesses((key) => {
      loads += 1;

      if (loads === 1) throw defect;

      return Effect.succeed(key);
    });

    expect(Cause.squash(yield* Effect.flip(Effect.sandbox(load("a"))))).toBe(defect);
    expect(yield* load("a")).toBe("a");
  }),
);

it.effect("interrupting one caller leaves the shared load running for the others", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<void>();
    const load = memoizeSuccesses((key) => Deferred.await(gate).pipe(Effect.as(key)));

    const interrupted = yield* startNow(load("a"));
    const waiting = yield* startNow(load("a"));
    yield* Fiber.interrupt(interrupted);
    yield* Deferred.succeed(gate, undefined);

    expect(yield* Fiber.join(waiting)).toBe("a");
  }),
);

it.effect("callers that share a failed load all see it, and the next call retries", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<void, string>();
    let loads = 0;

    const load = memoizeSuccesses((key) => {
      loads += 1;

      return loads === 1 ? Deferred.await(gate).pipe(Effect.as(key)) : Effect.succeed(key);
    });

    const first = yield* startNow(load("a"));
    const second = yield* startNow(load("a"));
    yield* Deferred.fail(gate, "offline");

    expect(yield* Effect.flip(Fiber.join(first))).toBe("offline");
    expect(yield* Effect.flip(Fiber.join(second))).toBe("offline");
    expect(loads).toBe(1);
    expect(yield* load("a")).toBe("a");
    expect(loads).toBe(2);
  }),
);

it.effect("callers in the same turn share a load that fails at once", () =>
  Effect.gen(function* () {
    let loads = 0;

    const load = memoizeSuccesses((key) => {
      loads += 1;

      return loads === 1 ? Effect.fail("offline") : Effect.succeed(key);
    });

    const first = yield* startNow(load("a"));
    const second = yield* startNow(load("a"));

    expect(yield* Effect.flip(Fiber.join(first))).toBe("offline");
    expect(yield* Effect.flip(Fiber.join(second))).toBe("offline");
    expect(loads).toBe(1);
  }),
);

it.effect("a load whose only caller is interrupted still finishes and is kept", () =>
  Effect.gen(function* () {
    const gate = yield* Deferred.make<void>();
    let loads = 0;

    const load = memoizeSuccesses((key) => {
      loads += 1;

      return Deferred.await(gate).pipe(Effect.as(key));
    });

    yield* Fiber.interrupt(yield* startNow(load("a")));
    yield* Deferred.succeed(gate, undefined);

    expect(yield* load("a")).toBe("a");
    expect(loads).toBe(1);
  }),
);

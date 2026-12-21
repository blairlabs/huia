import { Data, Deferred, Effect, Fiber, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { memoizeSuccesses } from "@/features/badges/memoize-successes";

class LoadFailed extends Data.TaggedError("LoadFailed")<{ readonly key: string }> {}

function run<A, E>(program: Effect.Effect<A, E>) {
  return Effect.runPromise(Effect.result(program));
}

test("concurrent callers share one load and later callers reuse its success", async () => {
  let loads = 0;
  const gate = Deferred.makeUnsafe<void>();

  const load = memoizeSuccesses((key) =>
    Effect.sync(() => {
      loads += 1;
    }).pipe(Effect.andThen(Deferred.await(gate)), Effect.as(`${key}!`)),
  );

  const first = run(load("a"));
  const second = run(load("a"));
  await Effect.runPromise(Deferred.succeed(gate, undefined));

  expect(await Promise.all([first, second])).toEqual([Result.succeed("a!"), Result.succeed("a!")]);
  expect(await run(load("a"))).toEqual(Result.succeed("a!"));
  expect(loads).toBe(1);
});

test("a failed load is shared with its waiters, then evicted so the next call retries", async () => {
  let loads = 0;

  const load = memoizeSuccesses((key) =>
    Effect.suspend(() => {
      loads += 1;

      return loads === 1 ? Effect.fail(new LoadFailed({ key })) : Effect.succeed(key);
    }),
  );

  expect(await run(load("a"))).toEqual(Result.fail(new LoadFailed({ key: "a" })));
  expect(await run(load("a"))).toEqual(Result.succeed("a"));
  expect(loads).toBe(2);
});

test("a defect reaches the caller and is evicted so the next call retries", async () => {
  const defect = new Error("loader bug");
  let loads = 0;

  const load = memoizeSuccesses((key) => {
    loads += 1;

    if (loads === 1) throw defect;

    return Effect.succeed(key);
  });

  await expect(Effect.runPromise(load("a"))).rejects.toBe(defect);
  expect(await run(load("a"))).toEqual(Result.succeed("a"));
});

test("interrupting one caller leaves the shared load running for the others", async () => {
  const gate = Deferred.makeUnsafe<void>();
  const load = memoizeSuccesses((key) => Deferred.await(gate).pipe(Effect.as(key)));

  const interrupted = Effect.runFork(load("a"));
  const waiting = run(load("a"));
  await Effect.runPromise(Fiber.interrupt(interrupted));
  await Effect.runPromise(Deferred.succeed(gate, undefined));

  expect(await waiting).toEqual(Result.succeed("a"));
});

import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { allResultsFailFast } from "@/lib/all-results-fail-fast";

const never = <A>() => new Promise<A>(() => {});

function after<A>(ms: number, settle: () => A): Promise<A> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(settle()), ms);
  });
}

test("successes resolve in input order", async () => {
  const result = await allResultsFailFast([
    after(5, () => Result.succeed("slow")),
    Promise.resolve(Result.succeed(2)),
  ]);

  expect(result).toStrictEqual(Result.succeed(["slow", 2]));
});

test("a typed failure settles without waiting for pending siblings", async () => {
  const result = await allResultsFailFast([
    never<Result.Result<number, string>>(),
    Promise.resolve(Result.fail("font missing")),
  ]);

  expect(result).toStrictEqual(Result.fail("font missing"));
});

test("a defect rejects without waiting for pending siblings", async () => {
  const defect = new Error("bug");

  await expect(
    allResultsFailFast([never<Result.Result<number, string>>(), Promise.reject(defect)]),
  ).rejects.toBe(defect);
});

test("a defect after a typed failure is handled instead of left unhandled", async () => {
  const unhandled: Error[] = [];

  const onUnhandled = (reason: Error) => {
    unhandled.push(reason);
  };

  process.on("unhandledRejection", onUnhandled);

  try {
    const late = new Promise<Result.Result<number, string>>((_resolve, reject) => {
      setTimeout(() => reject(new Error("late")), 5);
    });

    const result = await allResultsFailFast([late, Promise.resolve(Result.fail("first"))]);

    await after(20, () => undefined);

    expect(result).toStrictEqual(Result.fail("first"));
    expect(unhandled).toStrictEqual([]);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

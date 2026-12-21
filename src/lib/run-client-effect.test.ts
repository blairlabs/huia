import { Data, Effect, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { runClientEffect } from "@/lib/run-client-effect";

class Refused extends Data.TaggedError("Refused")<{ readonly reason: string }> {}

test("a successful program resolves to Result.succeed", async () => {
  expect(await runClientEffect(Effect.succeed(42))).toEqual(Result.succeed(42));
});

test("an expected failure resolves to Result.fail with the tagged error", async () => {
  const refused = new Refused({ reason: "closed" });

  expect(await runClientEffect(Effect.fail(refused))).toEqual(Result.fail(refused));
});

test("a defect rejects with the value the program died with", async () => {
  const defect = new Error("broken invariant");

  await expect(runClientEffect(Effect.die(defect))).rejects.toBe(defect);
});

test("a rejected promise brought in with Effect.promise rejects with the original rejection", async () => {
  const cause = new TypeError("Failed to fetch");

  await expect(runClientEffect(Effect.promise(() => Promise.reject(cause)))).rejects.toBe(cause);
});

test("an interrupted program rejects instead of resolving", async () => {
  await expect(runClientEffect(Effect.interrupt)).rejects.toThrow(
    "All fibers interrupted without error",
  );
});

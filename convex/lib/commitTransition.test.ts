import { Match, Result } from "effect";
import { expect, test } from "vite-plus/test";
import { commitTransition } from "@/convex/lib/commitTransition";
import { applied, ignored, rejected } from "@/shared/state-machine";

function recorder() {
  const calls: string[] = [];

  return {
    calls,
    write: (fields: { status: string }) => {
      calls.push(`write:${fields.status}`);

      return Promise.resolve();
    },
    runEffect: (effect: string) => {
      calls.push(`effect:${effect}`);

      return Promise.resolve();
    },
  };
}

test("a rejected transition comes back as TransitionRejectedError without writing or running effects", async () => {
  const { calls, write, runEffect } = recorder();

  const committed = await commitTransition(
    rejected<{ kind: "closed" }, "Only an open thing can close">(
      { kind: "closed" },
      "Only an open thing can close",
    ),
    write,
    runEffect,
  );

  const failure = Result.match(committed, {
    onSuccess: () => null,
    onFailure: Match.valueTags({
      TransitionRejectedError: (error) => ({ operation: error.operation, reason: error.reason }),
    }),
  });

  expect(failure).toEqual({
    operation: "commitTransition",
    reason: "Only an open thing can close",
  });
  expect(calls).toEqual([]);
});

test("an applied transition writes its fields before running its effects in order", async () => {
  const { calls, write, runEffect } = recorder();

  const committed = await commitTransition(
    applied({ kind: "closed" }, { status: "closed" }, ["notify", "archive"]),
    write,
    runEffect,
  );

  expect(Result.isSuccess(committed)).toBe(true);
  expect(calls).toEqual(["write:closed", "effect:notify", "effect:archive"]);
});

test("an ignored transition succeeds without writing", async () => {
  const { calls, write, runEffect } = recorder();

  const committed = await commitTransition(ignored({ kind: "open" }), write, runEffect);

  expect(Result.isSuccess(committed)).toBe(true);
  expect(calls).toEqual([]);
});

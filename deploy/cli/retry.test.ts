import { Effect, FileSystem, Layer, Path, Result } from "effect";
import { TestTerminal } from "effect/testing";
import { expect, test } from "vite-plus/test";
import { HttpRequestError, ReleaseError } from "./errors.ts";
import { retryWhileUnreachable } from "./retry.ts";

function failingOnce(failure: "Unreachable" | "InvalidJson" | "Other") {
  let attempts = 0;

  const attempt = Effect.suspend(() => {
    attempts += 1;

    if (attempts > 1) return Effect.succeed("done");

    return Effect.fail(
      failure === "Other"
        ? new ReleaseError({
            operation: "readRelease",
            reason: "NotRecorded",
            message: "no release",
          })
        : new HttpRequestError({
            operation: "fetchJson",
            reason: failure,
            host: "example.org",
            status: null,
            message: "Could not reach example.org.",
            cause: null,
          }),
    );
  });

  return { attempt, attempts: () => attempts };
}

async function retrying(failure: "Unreachable" | "InvalidJson" | "Other", input: string) {
  const { attempt, attempts } = failingOnce(failure);

  return await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestTerminal.inputText(input);

      const outcome = yield* Effect.result(retryWhileUnreachable(attempt));
      const terminal = (yield* TestTerminal.output).join("");

      return {
        attempts: attempts(),
        outcome: Result.isSuccess(outcome) ? outcome.success : outcome.failure._tag,
        terminal,
      };
    }).pipe(
      Effect.provide(Layer.mergeAll(TestTerminal.layer(), FileSystem.layerNoop({}), Path.layer)),
    ),
  );
}

test("an unreachable host is retried when the user agrees", async () => {
  const result = await retrying("Unreachable", "y\n");

  expect(result).toMatchObject({ attempts: 2, outcome: "done" });
  expect(result.terminal).toContain("Could not reach example.org. Try again?");
});

test("declining the retry stops after one attempt with a failure that does not repeat the network message", async () => {
  const result = await retrying("Unreachable", "n\n");

  expect(result).toMatchObject({ attempts: 1, outcome: "RetryDeclinedError" });
});

test("a failure that is not a network failure is returned without asking", async () => {
  const invalid = await retrying("InvalidJson", "");

  expect(invalid).toEqual({ attempts: 1, outcome: "HttpRequestError", terminal: "" });
  expect(await retrying("Other", "")).toMatchObject({ attempts: 1, outcome: "ReleaseError" });
});

test("quitting at the retry question returns the quit", async () => {
  expect(await retrying("Unreachable", "")).toMatchObject({ attempts: 1, outcome: "QuitError" });
});

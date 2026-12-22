import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Result } from "effect";
import { TestTerminal } from "effect/testing";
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

const retrying = Effect.fnUntraced(
  function* (failure: "Unreachable" | "InvalidJson" | "Other", input: string) {
    const { attempt, attempts } = failingOnce(failure);

    yield* TestTerminal.inputText(input);

    const outcome = yield* Effect.result(retryWhileUnreachable(attempt));
    const terminal = (yield* TestTerminal.output).join("");

    return {
      attempts: attempts(),
      outcome: Result.isSuccess(outcome) ? outcome.success : outcome.failure._tag,
      terminal,
    };
  },
  Effect.provide(Layer.mergeAll(TestTerminal.layer(), FileSystem.layerNoop({}), Path.layer)),
);

it.effect("an unreachable host is retried when the user agrees", () =>
  Effect.gen(function* () {
    const result = yield* retrying("Unreachable", "y\n");

    expect(result).toMatchObject({ attempts: 2, outcome: "done" });
    expect(result.terminal).toContain("Could not reach example.org. Try again?");
  }),
);

it.effect(
  "declining the retry stops after one attempt with a failure that does not repeat the network message",
  () =>
    Effect.gen(function* () {
      const result = yield* retrying("Unreachable", "n\n");

      expect(result).toMatchObject({ attempts: 1, outcome: "RetryDeclinedError" });
    }),
);

it.effect("a failure that is not a network failure is returned without asking", () =>
  Effect.gen(function* () {
    const invalid = yield* retrying("InvalidJson", "");

    expect(invalid).toEqual({ attempts: 1, outcome: "HttpRequestError", terminal: "" });
    expect(yield* retrying("Other", "")).toMatchObject({ attempts: 1, outcome: "ReleaseError" });
  }),
);

it.effect("quitting at the retry question returns the quit", () =>
  Effect.gen(function* () {
    expect(yield* retrying("Unreachable", "")).toMatchObject({ attempts: 1, outcome: "QuitError" });
  }),
);

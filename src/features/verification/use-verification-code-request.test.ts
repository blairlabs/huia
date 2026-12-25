import { afterEach, expect, it, test, vi } from "@effect/vitest";
import { Effect, Fiber, Option, Result } from "effect";
import type { AltchaHandle } from "@/features/verification/altcha-widget";
import { SpamCheckError } from "@/features/verification/spam-check-error";
import { runClientEffect } from "@/lib/run-client-effect";
import {
  requestVerificationCode,
  VerificationCodeRequestError,
} from "@/features/verification/use-verification-code-request";

afterEach(() => {
  vi.unstubAllGlobals();
});

function solvedAltcha(): AltchaHandle & { reset: ReturnType<typeof vi.fn<() => void>> } {
  return {
    solve: () => Effect.succeed("altcha-payload"),
    reset: vi.fn<() => void>(),
  };
}

async function request(altcha: AltchaHandle | null, email = "ana@example.com") {
  return await runClientEffect(requestVerificationCode(altcha, "launch", email));
}

async function requestFailure(altcha: AltchaHandle | null) {
  return Option.getOrThrow(Result.getFailure(await request(altcha)));
}

function appAnswers(response: () => Response | Promise<Response>) {
  const app = vi.fn<typeof fetch>(async () => await response());

  vi.stubGlobal("fetch", app);

  return app;
}

test("a sent code returns the receipt and resets the spam check", async () => {
  const altcha = solvedAltcha();

  const app = appAnswers(() =>
    Response.json({ email: "ana@example.com", verificationRequest: "token" }),
  );

  await expect(request(altcha, "Ana@example.com")).resolves.toStrictEqual(
    Result.succeed({ email: "ana@example.com", verificationRequest: "token" }),
  );
  expect(app.mock.calls[0]?.[1]?.body).toBe(
    JSON.stringify({ eventSlug: "launch", email: "Ana@example.com", altcha: "altcha-payload" }),
  );
  expect(altcha.reset).toHaveBeenCalledOnce();
});

test("a spam check that has not loaded fails as not ready", async () => {
  const failure = await requestFailure(null);

  expect(failure).toBeInstanceOf(SpamCheckError);
  expect(failure).toMatchObject({ reason: "NotReady" });
});

test("a failed spam check is returned without asking for a code", async () => {
  const failure = new SpamCheckError({
    operation: "solveSpamCheck",
    reason: "Failed",
    message: "The spam check failed. Try again.",
  });

  const altcha = { ...solvedAltcha(), solve: () => Effect.fail(failure) };
  const app = appAnswers(() => Response.json({}));

  await expect(request(altcha)).resolves.toStrictEqual(Result.fail(failure));
  expect(app).not.toHaveBeenCalled();
  expect(altcha.reset).toHaveBeenCalledOnce();
});

test("a refusal carries the app's message", async () => {
  appAnswers(() => Response.json({ message: "Registration has closed" }, { status: 400 }));

  const failure = await requestFailure(solvedAltcha());

  expect(failure).toBeInstanceOf(VerificationCodeRequestError);
  expect(failure).toMatchObject({
    reason: "Refused",
    eventSlug: "launch",
    status: 400,
    message: "Registration has closed",
  });
});

test("a failure without a readable refusal keeps its status", async () => {
  appAnswers(() => new Response("upstream exploded", { status: 502 }));

  const failure = await requestFailure(solvedAltcha());

  expect(failure).toBeInstanceOf(VerificationCodeRequestError);
  expect(failure).toMatchObject({ reason: "Failed", status: 502 });
});

test("a request that never reaches the app fails as unreachable", async () => {
  const cause = new TypeError("Failed to fetch");

  appAnswers(async () => await Promise.reject(cause));

  const failure = await requestFailure(solvedAltcha());

  expect(failure).toBeInstanceOf(VerificationCodeRequestError);
  expect(failure).toMatchObject({ reason: "Unreachable", cause });
});

test("a success without a readable receipt fails as an unexpected response", async () => {
  appAnswers(() => new Response("<html>", { status: 200 }));

  const failure = await requestFailure(solvedAltcha());

  expect(failure).toBeInstanceOf(VerificationCodeRequestError);
  expect(failure).toMatchObject({ reason: "UnexpectedResponse", status: 200 });
});

test("a spam check defect still rejects and resets the spam check", async () => {
  const defect = new Error("widget invariant broken");

  const altcha = {
    ...solvedAltcha(),
    solve: () => Effect.die(defect),
  };

  await expect(request(altcha)).rejects.toBe(defect);
  expect(altcha.reset).toHaveBeenCalledOnce();
});

function bodyThatFailsToRead(cause: unknown) {
  return new ReadableStream({
    start(controller) {
      controller.error(cause);
    },
  });
}

test("an error answer whose body cannot be read fails with its status", async () => {
  const cause = new TypeError("network error");

  appAnswers(() => new Response(bodyThatFailsToRead(cause), { status: 502 }));

  const failure = await requestFailure(solvedAltcha());

  expect(failure).toBeInstanceOf(VerificationCodeRequestError);
  expect(failure).toMatchObject({ reason: "Failed", status: 502, cause });
});

test("a success whose body cannot be read fails as an unexpected response with its status", async () => {
  const cause = new TypeError("network error");

  appAnswers(() => new Response(bodyThatFailsToRead(cause), { status: 200 }));

  const failure = await requestFailure(solvedAltcha());

  expect(failure).toBeInstanceOf(VerificationCodeRequestError);
  expect(failure).toMatchObject({ reason: "UnexpectedResponse", status: 200, cause });
});

it.effect("interrupting a request aborts it and resets the spam check", () =>
  Effect.gen(function* () {
    const altcha = solvedAltcha();
    const aborted = Promise.withResolvers<void>();

    const app = vi.fn<typeof fetch>(
      async (_input, init) =>
        await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted.resolve();
            reject(new Error("aborted"));
          });
        }),
    );

    vi.stubGlobal("fetch", app);

    const fiber = yield* Effect.forkChild(
      requestVerificationCode(altcha, "launch", "ana@example.com"),
    );

    yield* Effect.promise(() => vi.waitFor(() => expect(app).toHaveBeenCalledOnce()));
    yield* Fiber.interrupt(fiber);
    yield* Effect.promise(() => aborted.promise);

    expect(altcha.reset).toHaveBeenCalledOnce();
  }),
);

import { ConvexError } from "convex/values";
import { Data, Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { PlaceSearch } from "@/convex/lib/placeSearch";
import { loggedLines } from "@/convex/lib/log.testHelper";
import { casesHandled } from "@/shared/defects";
import { annotateLogFields } from "@/shared/effect-line-logger";
import { errorLogFields } from "@/shared/error-log-fields";

class LookupError extends Data.TaggedError("LookupError")<{
  readonly operation: "lookup";
  readonly reason: "Missing" | "Refused";
  readonly status: number;
  readonly message: string;
  readonly cause: unknown;
}> {}

const missing = new LookupError({
  operation: "lookup",
  reason: "Missing",
  status: 404,
  message: "Lookup of https://example.test/secret-token failed",
  cause: new Error("secret-token"),
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function answerLookup(error: LookupError): string | ConvexError<string> {
  return error.reason === "Missing" ? "fallback" : new ConvexError("Lookup was refused");
}

test("a program's value is returned without logging", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

  expect(await runConvexAction(Effect.succeed("found"), answerLookup)).toBe("found");
  expect(warn).not.toHaveBeenCalled();
});

test("a typed failure answered with a value returns it and logs only safe fields", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

  expect(await runConvexAction(Effect.fail(missing), answerLookup)).toBe("fallback");

  expect(warn).toHaveBeenCalledOnce();
  expect(loggedLines(warn)).toEqual([
    {
      level: "warn",
      message: "Convex action failed",
      errorTag: "LookupError",
      operation: "lookup",
      reason: "Missing",
      status: 404,
    },
  ]);
});

test("a program's logs are one flat JSON line each, without the email addresses in an error or its cause", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const informed = vi.spyOn(console, "info").mockImplementation(() => {});

  const rejected = new Error("Rejected ana@example.com", {
    cause: new Error("550 ben@example.com unknown"),
  });

  await runConvexAction(
    Effect.gen(function* () {
      yield* Effect.logInfo("Lookup started", { lookupId: "l1" });
      yield* Effect.logError("Lookup lost", { lookupId: "l1", ...errorLogFields(rejected) });
      yield* Effect.logError("Lookup lost", rejected);
      yield* Effect.logError("Lookup lost", { lookupId: "l1", err: rejected });
    }),
    casesHandled,
  );

  const scrubbed = { errorMessages: ["Rejected [email]", "550 [email] unknown"] };

  expect(loggedLines(informed)).toEqual([
    { level: "info", message: "Lookup started", lookupId: "l1" },
  ]);
  expect(loggedLines(logged)).toEqual([
    expect.objectContaining({
      level: "error",
      message: "Lookup lost",
      lookupId: "l1",
      ...scrubbed,
    }),
    expect.objectContaining({ level: "error", message: "Lookup lost", ...scrubbed }),
    {
      level: "error",
      message: "Lookup lost",
      lookupId: "l1",
      err: expect.stringContaining("not logged"),
    },
  ]);
  expect(JSON.stringify(loggedLines(logged))).not.toMatch(/ana@|ben@/);
});

test("a typed failure answered with a ConvexError throws it", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});

  const refused = new LookupError({
    operation: "lookup",
    reason: "Refused",
    status: 403,
    message: "Lookup was refused",
    cause: null,
  });

  await expect(runConvexAction(Effect.fail(refused), answerLookup)).rejects.toEqual(
    new ConvexError("Lookup was refused"),
  );
});

test("a program that answers its own failure with a ConvexError throws it without logging", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const refused = new ConvexError("Lookup was refused");

  await expect(
    runConvexAction(Effect.fail(missing).pipe(Effect.orElseSucceed(() => refused)), casesHandled),
  ).rejects.toBe(refused);
  expect(warn).not.toHaveBeenCalled();
});

test("a defect rejects unchanged without being answered", async () => {
  const defect = new Error("invariant broken");
  const answer = vi.fn<typeof answerLookup>(answerLookup);

  await expect(runConvexAction(Effect.die(defect), answer)).rejects.toBe(defect);
  expect(answer).not.toHaveBeenCalled();
});

test("a typed failure whose finalizer dies rejects as a defect, unlogged and unanswered", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const answer = vi.fn<typeof answerLookup>(answerLookup);

  await expect(
    runConvexAction(
      Effect.fail(missing).pipe(Effect.ensuring(Effect.die(new Error("cleanup broken")))),
      answer,
    ),
  ).rejects.toBeDefined();
  expect(answer).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});

test("programs get PlaceSearch from the action layer", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => await Promise.resolve(Response.json({ features: [] }))),
  );

  const places = await runConvexAction(
    PlaceSearch.pipe(Effect.flatMap((search) => search.search("Auckland"))),
    () => new ConvexError("Location search is unavailable right now"),
  );

  expect(places).toEqual([]);
});

test("annotated fields join every line the program logs, and a call's own field wins", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

  await runConvexAction(
    Effect.gen(function* () {
      yield* Effect.logWarning("First step failed", { reason: "Timeout" });
      yield* Effect.logWarning("Second step failed", { checkoutId: "override" });
    }).pipe(
      Effect.as("done"),
      annotateLogFields({ checkoutId: "checkout_1", stripeSessionId: "cs_1" }),
    ),
    answerLookup,
  );

  expect(loggedLines(warn)).toEqual([
    {
      level: "warn",
      message: "First step failed",
      checkoutId: "checkout_1",
      stripeSessionId: "cs_1",
      reason: "Timeout",
    },
    {
      level: "warn",
      message: "Second step failed",
      checkoutId: "override",
      stripeSessionId: "cs_1",
    },
  ]);
});

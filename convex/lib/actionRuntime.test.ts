import { ConvexError } from "convex/values";
import { Data, Effect, Struct } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import { PlaceSearch } from "@/convex/lib/placeSearch";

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
  const logged = String(warn.mock.calls[0]?.[0]);
  const record: unknown = JSON.parse(logged);

  expect(record).toMatchObject({
    level: "WARN",
    message: [
      "Convex action failed",
      Struct.pick(missing, ["_tag", "operation", "reason", "status"]),
    ],
  });
  expect(logged).not.toContain("secret-token");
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

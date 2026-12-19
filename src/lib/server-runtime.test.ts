import { Data, Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { runServerRoute } = await import("@/lib/server-runtime");

class RouteFailure extends Data.TaggedError("RouteFailure")<{
  readonly status: number;
  readonly cause?: Error;
}> {}

afterEach(() => {
  vi.restoreAllMocks();
});

test("a typed failure is answered with the route's response", async () => {
  const response = await runServerRoute(
    Effect.fail(new RouteFailure({ status: 503 })),
    (error) => new Response(null, { status: error.status }),
  );

  expect(response.status).toBe(503);
});

test("a typed failure logged to stderr keeps its tag, its fields and its nested fetch error code", async () => {
  const stdout = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const stderr = vi.spyOn(console, "error").mockImplementation(() => undefined);

  const cause = new TypeError("fetch failed", {
    cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
  });

  await runServerRoute(
    Effect.fail(new RouteFailure({ status: 503, cause })),
    (error) => new Response(null, { status: error.status }),
  );

  const logged = stderr.mock.calls.flat().map(String).join(" ");

  expect(logged).toContain("Server route failed");
  expect(logged).toContain("RouteFailure");
  expect(logged).toContain('"status":503');
  expect(logged).toContain("fetch failed");
  expect(logged).toContain('"code":"ECONNREFUSED"');
  expect(stdout).not.toHaveBeenCalled();
});

test("route programs log errors to stderr and information to stdout", async () => {
  const stdout = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  const stderr = vi.spyOn(console, "error").mockImplementation(() => undefined);

  await runServerRoute(
    Effect.gen(function* () {
      yield* Effect.logError("Feed cache read failed");
      yield* Effect.logInfo("Feed served");

      return new Response(null);
    }),
    () => new Response(null, { status: 503 }),
  );

  expect(info.mock.calls.flat().map(String).join(" ")).toContain("Feed served");
  expect(stderr.mock.calls.flat().map(String).join(" ")).toContain("Feed cache read failed");
  expect(stdout).not.toHaveBeenCalled();
});

test("a typed failure answered with a client error is not logged", async () => {
  const stdout = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const stderr = vi.spyOn(console, "error").mockImplementation(() => undefined);

  await runServerRoute(
    Effect.fail(new RouteFailure({ status: 413 })),
    (error) => new Response(null, { status: error.status }),
  );

  expect(stdout).not.toHaveBeenCalled();
  expect(stderr).not.toHaveBeenCalled();
});

test("a defect still rejects instead of becoming a response", async () => {
  const defect = new Error("invariant broken");

  await expect(
    runServerRoute(Effect.die(defect), () => new Response(null, { status: 503 })),
  ).rejects.toBe(defect);
});

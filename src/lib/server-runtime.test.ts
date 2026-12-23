import { Data, Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { serverLogLines } from "@/lib/server-log-test-helper";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { runServerRoute } = await import("@/lib/server-runtime");

class RouteFailure extends Data.TaggedError("RouteFailure")<{
  readonly status: number;
  readonly cause?: Error;
}> {}

const routed = {
  request: new Request("http://localhost:3000/events.json?token=s3cret"),
  route: "/events.json",
};

afterEach(() => {
  vi.restoreAllMocks();
});

test("a typed failure is answered with the route's response", async () => {
  const response = await runServerRoute(
    routed,
    Effect.fail(new RouteFailure({ status: 503 })),
    (error) => new Response(null, { status: error.status }),
  );

  expect(response.status).toBe(503);
});

test("a typed failure answered with a 5xx is one log line with its route, tag and nested fetch error code", async () => {
  const stderr = vi.spyOn(console, "error").mockImplementation(() => undefined);

  const cause = new TypeError("fetch failed", {
    cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
  });

  await runServerRoute(
    routed,
    Effect.fail(new RouteFailure({ status: 503, cause })),
    (error) => new Response(null, { status: error.status }),
  );

  const lines = serverLogLines(stderr);

  expect(lines).toEqual([
    expect.objectContaining({
      level: "error",
      severity: "ERROR",
      message: "Server route failed",
      route: "/events.json",
      method: "GET",
      status: 503,
      errorTag: "RouteFailure",
      errorCodes: [null, null, "ECONNREFUSED"],
    }),
  ]);
  expect(JSON.stringify(lines)).not.toContain("s3cret");
});

test("route programs log errors to stderr and information to stdout", async () => {
  const stdout = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  const stderr = vi.spyOn(console, "error").mockImplementation(() => undefined);

  await runServerRoute(
    routed,
    Effect.gen(function* () {
      yield* Effect.logError("Feed cache read failed");
      yield* Effect.logInfo("Feed served");

      return new Response(null);
    }),
    () => new Response(null, { status: 503 }),
  );

  expect(serverLogLines(info)).toEqual([
    { level: "info", severity: "INFO", message: "Feed served" },
  ]);
  expect(serverLogLines(stderr)).toEqual([
    { level: "error", severity: "ERROR", message: "Feed cache read failed" },
  ]);
  expect(stdout).not.toHaveBeenCalled();
});

test("a typed failure answered with a client error is not logged", async () => {
  const stdout = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const stderr = vi.spyOn(console, "error").mockImplementation(() => undefined);

  await runServerRoute(
    routed,
    Effect.fail(new RouteFailure({ status: 413 })),
    (error) => new Response(null, { status: error.status }),
  );

  expect(stdout).not.toHaveBeenCalled();
  expect(stderr).not.toHaveBeenCalled();
});

test("a defect still rejects instead of becoming a response", async () => {
  const defect = new Error("invariant broken");

  await expect(
    runServerRoute(routed, Effect.die(defect), () => new Response(null, { status: 503 })),
  ).rejects.toBe(defect);
});

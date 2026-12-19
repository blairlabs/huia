import { Data, Effect } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";

vi.stubEnv("VITE_APP_URL", "http://localhost:3000");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { runServerRoute } = await import("@/lib/server-runtime");

class RouteFailure extends Data.TaggedError("RouteFailure")<{ readonly status: number }> {}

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

test("a typed failure answered with a server error is logged with its tag", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

  await runServerRoute(
    Effect.fail(new RouteFailure({ status: 503 })),
    (error) => new Response(null, { status: error.status }),
  );

  const logged = log.mock.calls.flat().map(String).join(" ");

  expect(logged).toContain("Server route failed");
  expect(logged).toContain("RouteFailure");
});

test("a typed failure answered with a client error is not logged", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

  await runServerRoute(
    Effect.fail(new RouteFailure({ status: 413 })),
    (error) => new Response(null, { status: error.status }),
  );

  expect(log).not.toHaveBeenCalled();
});

test("a defect still rejects instead of becoming a response", async () => {
  const defect = new Error("invariant broken");

  await expect(
    runServerRoute(Effect.die(defect), () => new Response(null, { status: 503 })),
  ).rejects.toBe(defect);
});

import { afterEach, expect, test, vi } from "vite-plus/test";
import { serverErrorFields, writeServerLog } from "@/lib/server-log";
import { serverLogLines } from "@/lib/server-log-test-helper";

afterEach(() => {
  vi.restoreAllMocks();
});

test("a line carries the severity name Google Cloud reads beside Huia's level", () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

  writeServerLog("warn", "Secret is not set", { route: "/mcp", status: undefined });

  expect(serverLogLines(warned)).toEqual([
    { level: "warn", severity: "WARNING", message: "Secret is not set", route: "/mcp" },
  ]);
});

test("a failed Convex function is logged by its Request ID, without the arguments Convex quotes", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  const refused = new Error(
    '[Request ID: 79f852b8a130fa3d] Server Error\nArgumentValidationError: Object: {token: "s3cret"}',
  );

  writeServerLog(
    "error",
    "Query failed",
    serverErrorFields(new Error("No result", { cause: refused })),
  );

  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({
      convexRequestId: "79f852b8a130fa3d",
      errorMessages: ["No result", "[Request ID: 79f852b8a130fa3d] Server Error"],
    }),
  ]);
  expect(JSON.stringify(serverLogLines(logged))).not.toContain("s3cret");
});

import { afterEach, expect, test, vi } from "vite-plus/test";
import { logSweep, writeLog } from "@/convex/lib/log";
import { captureLogLines, loggedLines } from "@/convex/lib/log.testHelper";
import { errorLogFields } from "@/shared/error-log-fields";

afterEach(() => {
  vi.restoreAllMocks();
});

test("writeLog writes one JSON line with the level, message and named fields to that level's console method", () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

  writeLog("warn", "Recovering stalled campaign batch", { campaignId: "c1", batchNumber: 2 });

  expect(loggedLines(warned)).toEqual([
    {
      level: "warn",
      message: "Recovering stalled campaign batch",
      campaignId: "c1",
      batchNumber: 2,
    },
  ]);
});

test("a line too long for Convex keeps its IDs and error messages but not its stacks", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  writeLog("error", "Email could not be cancelled", {
    deliveryId: "d1",
    errorMessages: ["Rejected"],
    errorStacks: ["漢".repeat(12_000)],
  });

  expect(loggedLines(logged)).toEqual([
    {
      level: "error",
      message: "Email could not be cancelled",
      deliveryId: "d1",
      errorMessages: ["Rejected"],
    },
  ]);
});

test("an email address in an error or its cause does not reach the line", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  writeLog("error", "Email could not be cancelled", {
    deliveryId: "d1",
    ...errorLogFields(
      new Error("Rejected ana@example.com", { cause: new Error("550 ben@example.com unknown") }),
    ),
  });

  expect(loggedLines(logged)).toEqual([
    expect.objectContaining({
      deliveryId: "d1",
      errorMessages: ["Rejected [email]", "550 [email] unknown"],
    }),
  ]);
  expect(JSON.stringify(loggedLines(logged))).not.toMatch(/ana@|ben@/);
});

test("a sweep logs its counts once it handled something, and nothing before that", () => {
  const logs = captureLogLines();

  logSweep("Swept", { codesDeleted: 0, challengesDeleted: 0 });
  expect(logs()).toEqual([]);

  logSweep("Swept", { codesDeleted: 0, challengesDeleted: 3 });
  expect(logs()).toEqual([
    { level: "info", message: "Swept", codesDeleted: 0, challengesDeleted: 3 },
  ]);
});

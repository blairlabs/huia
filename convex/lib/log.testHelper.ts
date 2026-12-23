import { inspect } from "node:util";
import { Predicate, Result } from "effect";
import { onTestFinished, vi } from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
import { z } from "zod";
import { parseJson } from "@/shared/json";

const logPrimitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const logLine = z
  .object({ level: z.enum(["error", "warn", "info"]), message: z.string() })
  .catchall(z.union([logPrimitive, z.array(logPrimitive)]));

function parseLogLine([line]: unknown[]): z.infer<typeof logLine> {
  return logLine.parse(Result.getOrThrow(parseJson(inspect(line))));
}

/**
 * Parses each log line written to a spied `console` method as Convex stores it.
 *
 * @throws When a line is not JSON or not in the shared log shape.
 */
export function loggedLines(
  spy: MockInstance<(...data: unknown[]) => void>,
): z.infer<typeof logLine>[] {
  return spy.mock.calls.map(parseLogLine);
}

/**
 * Captures the running test's log lines, and returns a function that reads them: errors, then warnings, then info.
 * It leaves out plain text, which is `convex-test` reporting a scheduled function that threw.
 */
export function captureLogLines(): () => z.infer<typeof logLine>[] {
  const spies = (["error", "warn", "info"] as const).map((level) =>
    vi
      .spyOn(console, level)
      .mockClear()
      .mockImplementation(() => {}),
  );

  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore();
  });

  return () =>
    spies.flatMap((spy) =>
      spy.mock.calls.filter(([line]) => !Predicate.isString(line)).map(parseLogLine),
    );
}

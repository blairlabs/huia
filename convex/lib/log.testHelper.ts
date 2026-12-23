import { inspect } from "node:util";
import { Result } from "effect";
import type { MockInstance } from "vite-plus/test";
import { z } from "zod";
import { parseJson } from "@/shared/json";

const logPrimitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const logLine = z
  .object({ level: z.enum(["error", "warn", "info"]), message: z.string() })
  .catchall(z.union([logPrimitive, z.array(logPrimitive)]));

/**
 * Parses each log line written to a spied `console` method as Convex stores it.
 *
 * @throws When a line is not JSON or not in the shared log shape.
 */
export function loggedLines(
  spy: MockInstance<(...data: unknown[]) => void>,
): z.infer<typeof logLine>[] {
  return spy.mock.calls.map(([line]) => logLine.parse(Result.getOrThrow(parseJson(inspect(line)))));
}

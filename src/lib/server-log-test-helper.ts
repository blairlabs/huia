import { Result } from "effect";
import type { MockInstance } from "vite-plus/test";
import { z } from "zod";
import { parseJson } from "@/shared/json";

const serverLogLine = z.looseObject({
  level: z.enum(["error", "warn", "info"]),
  severity: z.enum(["ERROR", "WARNING", "INFO"]),
  message: z.string(),
});

/**
 * Parses each web server log line written to a spied `console` method.
 *
 * @throws When something other than one JSON log line was printed.
 */
export function serverLogLines(
  spy: MockInstance<(...data: unknown[]) => void>,
): z.infer<typeof serverLogLine>[] {
  return spy.mock.calls.map((printed) =>
    serverLogLine.parse(Result.getOrThrow(parseJson(z.tuple([z.string()]).parse(printed)[0]))),
  );
}

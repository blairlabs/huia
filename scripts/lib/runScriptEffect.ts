import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import type { Result } from "effect";

/**
 * Runs a `scripts/lib` program for a caller that is not an Effect program yet. Remove each call when its caller becomes one.
 *
 * @returns The program's success or typed failure.
 * @throws {unknown} A defect in the program, as a rejection.
 */
export function runScriptEffect<A, E>(
  program: Effect.Effect<A, E, NodeServices.NodeServices>,
): Promise<Result.Result<A, E>> {
  return Effect.runPromise(Effect.result(program).pipe(Effect.provide(NodeServices.layer)));
}

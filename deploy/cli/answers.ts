import { Effect } from "effect";

/**
 * Trims a `Prompt.String` answer and asks again while it is empty.
 *
 * @returns The trimmed answer, or fails with the message the prompt shows when the answer is empty.
 */
export function requiredAnswer(answer: string): Effect.Effect<string, string> {
  const trimmed = answer.trim();

  return trimmed
    ? Effect.succeed(trimmed)
    : Effect.fail("This one is required. Type an answer, then press Enter.");
}

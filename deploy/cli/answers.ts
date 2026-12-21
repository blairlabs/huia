import { Effect } from "effect";
import { Prompt } from "effect/cli";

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

/**
 * Asks a yes/no question that is answered with Enter: an answer starting with `y` is yes, a blank answer is `initial`, and anything else is no.
 *
 * `Prompt.Confirm` submits on the `y` or `n` key alone, so the Enter that follows answers the next prompt.
 */
export function confirm(message: string, initial: boolean): Prompt.Prompt<boolean> {
  return Prompt.String({ message: `${message} (${initial ? "Y/n" : "y/N"})` }).pipe(
    Prompt.map((answer) => {
      const choice = answer.trim().toLowerCase();

      return choice ? choice.startsWith("y") : initial;
    }),
  );
}

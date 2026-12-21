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
 * Asks a yes/no question that is answered with Enter: `y` or `n`, or a blank answer for `initial`.
 *
 * `Prompt.Confirm` submits on the `y` or `n` key alone, so the Enter that follows answers the next prompt.
 */
export function confirm(message: string, initial: boolean): Prompt.Prompt<boolean> {
  return Prompt.String({
    message: `${message} (${initial ? "Y/n" : "y/N"})`,
    validate: (answer) => {
      const choice = answer.trim().toLowerCase();

      return choice === "" || choice.startsWith("y") || choice.startsWith("n")
        ? Effect.succeed(choice)
        : Effect.fail("Type y or n, then press Enter.");
    },
  }).pipe(Prompt.map((choice) => (choice === "" ? initial : choice.startsWith("y"))));
}

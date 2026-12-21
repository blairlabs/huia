import { Effect, Schedule } from "effect";
import { Prompt } from "effect/cli";
import { HttpRequestError, RetryDeclinedError } from "./errors.ts";

function isUnreachable(failure: unknown): failure is HttpRequestError {
  return failure instanceof HttpRequestError && failure.reason === "Unreachable";
}

function askToRetry({ host, message }: HttpRequestError) {
  return Effect.flatMap(
    Prompt.Confirm({ message: `${message} Try again?`, initial: true }),
    (again) =>
      again
        ? Effect.succeed(true)
        : Effect.fail(
            new RetryDeclinedError({
              operation: "retryWhileUnreachable",
              reason: "Declined",
              host,
              message: `Stopped without trying ${host} again. Run the command again when the connection is back.`,
            }),
          ),
  );
}

/**
 * Runs `attempt`, and after each failure to reach the host asks whether to try again, showing the reason in the question.
 *
 * @returns The first success, the first failure that is not a transient network failure, `RetryDeclinedError` when the user declines (the network message has already been shown), or `QuitError` when the user quits at the question.
 */
export function retryWhileUnreachable<A, E, R>(attempt: Effect.Effect<A, E, R>) {
  return Effect.retry(attempt, ($) =>
    $(Schedule.forever).pipe(
      Schedule.while(({ input }) => (isUnreachable(input) ? askToRetry(input) : false)),
    ),
  );
}

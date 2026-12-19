/// <reference types="node" />
import { Result } from "effect";
import { HttpRequestError, RetryDeclinedError } from "./errors.ts";
import type { PromptInputEndedError } from "./errors.ts";
import { confirm } from "./prompt.ts";

/**
 * Runs `attempt`, and after each failure to reach the host asks whether to try again, showing the reason in the question.
 *
 * @returns The first success, the first failure that is not a transient network failure, `RetryDeclinedError` when the user declines (the network message has already been shown), or `PromptInputEndedError` when input ends at the question.
 */
export async function retryWhileUnreachable<A, E extends Error>(
  attempt: () => Promise<Result.Result<A, E>>,
): Promise<Result.Result<A, E | RetryDeclinedError | PromptInputEndedError>> {
  for (;;) {
    const outcome = await attempt();

    if (
      Result.isSuccess(outcome) ||
      !(outcome.failure instanceof HttpRequestError) ||
      outcome.failure.reason !== "Unreachable"
    ) {
      return outcome;
    }

    const { host, message } = outcome.failure;
    const again = await confirm(`${message} Try again?`, true);

    if (Result.isFailure(again)) return Result.fail(again.failure);

    if (!again.success) {
      return Result.fail(
        new RetryDeclinedError({
          operation: "retryWhileUnreachable",
          reason: "Declined",
          host,
          message: `Stopped without trying ${host} again. Run the command again when the connection is back.`,
        }),
      );
    }
  }
}

/// <reference types="node" />
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../../../shared/auth.ts";
import { Match, Result } from "effect";
import { runAdminAction } from "../convex.ts";
import type { DeployCliError, PromptInputEndedError } from "../errors.ts";
import { askRequired, askSecret } from "../prompt.ts";
import { retryWhileUnreachable } from "../retry.ts";
import { requireSetting } from "../settings.ts";

async function askPassword(): Promise<Result.Result<string, PromptInputEndedError>> {
  for (;;) {
    const entered = await askSecret(
      `Password (${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters, not saved on this server)`,
    );

    if (Result.isFailure(entered)) return entered;

    const password = entered.success;

    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      console.log(`Use ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
      continue;
    }

    const again = await askSecret("Type the password again");

    if (Result.isFailure(again)) return again;

    if (again.success === password) return Result.succeed(password);

    console.log("The passwords did not match.");
  }
}

/**
 * Prompts for details and creates the deployment's first Admin via `setup:createAdmin`, asking again when Convex rejects the details and offering a retry when Convex cannot be reached.
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function adminStep(): Promise<Result.Result<void, DeployCliError>> {
  console.log("\nCreate the first admin. They sign in with this email and password.\n");

  const settings = Result.all({
    cloudUrl: requireSetting("CONVEX_URL"),
    deployKey: requireSetting("CONVEX_DEPLOY_KEY"),
  });

  if (Result.isFailure(settings)) return Result.fail(settings.failure);

  const { cloudUrl, deployKey } = settings.success;

  for (;;) {
    const name = await askRequired("Your name");

    if (Result.isFailure(name)) return Result.fail(name.failure);

    const email = await askRequired("Your email");

    if (Result.isFailure(email)) return Result.fail(email.failure);

    const password = await askPassword();

    if (Result.isFailure(password)) return Result.fail(password.failure);

    const created = await retryWhileUnreachable(() =>
      runAdminAction(cloudUrl, deployKey, "setup:createAdmin", {
        name: name.success,
        email: email.success,
        password: password.success,
      }),
    );

    if (Result.isSuccess(created)) {
      console.log(`${email.success} is an admin.`);

      return Result.void;
    }

    const reprompt = Match.value(created.failure).pipe(
      Match.tag("ConvexActionError", (error) => error.reason === "Rejected"),
      Match.orElse(() => false),
    );

    if (!reprompt) return Result.fail(created.failure);

    console.log(created.failure.message);
  }
}

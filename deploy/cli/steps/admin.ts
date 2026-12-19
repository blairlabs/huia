/// <reference types="node" />
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../../../shared/auth.ts";
import { Result } from "effect";
import { runAdminAction } from "../convex.ts";
import type { DeployCliError } from "../errors.ts";
import { askRequired, askSecret } from "../prompt.ts";
import { requireSetting } from "../settings.ts";

async function askPassword(): Promise<string> {
  for (;;) {
    const password = await askSecret(
      `Password (${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters, not saved on this server)`,
    );

    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      console.log(`Use ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
      continue;
    }

    if ((await askSecret("Type the password again")) === password) return password;

    console.log("The passwords did not match.");
  }
}

/**
 * Prompts for details and creates the deployment's first Admin via `setup:createAdmin`, retrying on error.
 *
 * @returns Nothing on success, or a `DeployCliError` when a setting or file the step needs is missing or cannot be read or written.
 */
export async function adminStep(): Promise<Result.Result<void, DeployCliError>> {
  console.log("\nCreate the first Admin. They sign in with this email and password.\n");

  const settings = Result.all({
    cloudUrl: requireSetting("CONVEX_URL"),
    deployKey: requireSetting("CONVEX_DEPLOY_KEY"),
  });

  if (Result.isFailure(settings)) return Result.fail(settings.failure);

  const { cloudUrl, deployKey } = settings.success;

  for (;;) {
    const name = await askRequired("Your name");
    const email = await askRequired("Your email");
    const password = await askPassword();

    try {
      await runAdminAction(cloudUrl, deployKey, "setup:createAdmin", { name, email, password });
      console.log(`${email} is an Admin.`);

      return Result.void;
    } catch (cause) {
      console.log(cause instanceof Error ? cause.message : String(cause));
    }
  }
}

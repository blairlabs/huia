/// <reference types="node" />
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../../../shared/auth.ts";
import { runAdminAction } from "../convex.ts";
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

/** Prompts for details and creates the deployment's first Admin via `setup:createAdmin`, retrying on error. */
export async function adminStep(): Promise<void> {
  console.log("\nCreate the first Admin. They sign in with this email and password.\n");

  const cloudUrl = requireSetting("CONVEX_URL");
  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");

  for (;;) {
    const name = await askRequired("Your name");
    const email = await askRequired("Your email");
    const password = await askPassword();

    try {
      await runAdminAction(cloudUrl, deployKey, "setup:createAdmin", { name, email, password });
      console.log(`${email} is an Admin.`);

      return;
    } catch (cause) {
      console.log(cause instanceof Error ? cause.message : String(cause));
    }
  }
}

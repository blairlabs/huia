import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../../../shared/auth.ts";
import { Console, Effect, Match, Redacted, Result } from "effect";
import { Prompt } from "effect/cli";
import { requiredAnswer } from "../answers.ts";
import { runAdminAction } from "../convex.ts";
import { retryWhileUnreachable } from "../retry.ts";
import { requireSetting } from "../settings.ts";

const askPassword = Effect.gen(function* () {
  for (;;) {
    const password = Redacted.value(
      yield* Prompt.Password({
        message: `Password (${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters, not saved on this server)`,
      }),
    ).trim();

    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      yield* Console.log(`Use ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
      continue;
    }

    const again = Redacted.value(
      yield* Prompt.Password({ message: "Type the password again" }),
    ).trim();

    if (again === password) return password;

    yield* Console.log("The passwords did not match.");
  }
});

/**
 * Prompts for details and creates the deployment's first Admin via `setup:createAdmin`, asking again when Convex rejects the details and offering a retry when Convex cannot be reached.
 *
 * @returns Nothing on success, or a `DeployCliError` when a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const adminStep = Effect.gen(function* () {
  yield* Console.log("\nCreate the first admin. They sign in with this email and password.\n");

  const { cloudUrl, deployKey } = yield* Effect.all({
    cloudUrl: requireSetting("CONVEX_URL"),
    deployKey: Effect.map(requireSetting("CONVEX_DEPLOY_KEY"), (key) => Redacted.make(key)),
  });

  for (;;) {
    const name = yield* Prompt.String({ message: "Your name", validate: requiredAnswer });
    const email = yield* Prompt.String({ message: "Your email", validate: requiredAnswer });
    const password = yield* askPassword;

    const created = yield* Effect.result(
      retryWhileUnreachable(
        runAdminAction(cloudUrl, deployKey, "setup:createAdmin", { name, email, password }),
      ),
    );

    if (Result.isSuccess(created)) {
      yield* Console.log(`${email} is an admin.`);

      return;
    }

    const reprompt = Match.value(created.failure).pipe(
      Match.tag("ConvexActionError", (error) => error.reason === "Rejected"),
      Match.orElse(() => false),
    );

    if (!reprompt) return yield* Effect.fail(created.failure);

    yield* Console.log(created.failure.message);
  }
});

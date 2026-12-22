import { Console, Effect } from "effect";
import { Prompt } from "effect/cli";
import { z } from "zod";
import { confirm } from "../answers.ts";
import { Docker, isInstalled } from "../docker.ts";
import { updateServiceEnv } from "../settings.ts";

function dsnAnswer(answer: string): Effect.Effect<string, string> {
  const dsn = answer.trim();

  return !dsn || z.url({ protocol: /^https?$/ }).safeParse(dsn).success
    ? Effect.succeed(dsn)
    : Effect.fail(
        "That is not a URL. Paste the DSN from your Sentry project, or press Enter to leave reporting off.",
      );
}

/**
 * Prompts for an optional Sentry DSN, updates `VITE_SENTRY_DSN` for `huia`, and restarts `huia` if installed.
 *
 * @returns Nothing on success, or a `DeployCliError` when a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export const errorTrackingStep = Effect.gen(function* () {
  yield* Console.log(`
Huia sends browser errors to the Sentry DSN you paste here. Released images carry no
DSN, so this turns reporting on with your own account and project.

When something breaks, the browser sends:

  - the error message and stack, with email addresses replaced by [email]
  - page URLs without query strings, with ticket links replaced by /t/:token
  - recent page navigations and network requests, scrubbed the same way
  - the browser and operating system

It never sends who is signed in, cookies, form input or request bodies, and it records
no performance traces, no session replays and no console output.

Released images carry no source maps, so stack traces read as minified code unless you
build your own image with your own Sentry settings, as docs/error-tracking.md describes.
`);

  const enabled = yield* confirm("Turn on error reporting?", false);

  const dsn = enabled
    ? yield* Prompt.String({
        message:
          "DSN from your Sentry project, a URL like https://key@errors.example.org/1 (press Enter to leave reporting off)",
        validate: dsnAnswer,
      })
    : "";

  yield* updateServiceEnv("huia", { VITE_SENTRY_DSN: dsn || undefined });

  if (yield* isInstalled("huia")) yield* (yield* Docker).composeUp("huia");

  yield* Console.log(dsn ? "Error reporting is on." : "Error reporting is off.");
});

/// <reference types="node" />
import { Result } from "effect";
import { z } from "zod";
import { composeUp, installedServices } from "../docker.ts";
import type { DeployCliError, PromptInputEndedError } from "../errors.ts";
import { ask, confirm } from "../prompt.ts";
import { updateServiceEnv } from "../settings.ts";

async function askDsn(): Promise<Result.Result<string, PromptInputEndedError>> {
  for (;;) {
    const dsn = await ask(
      "DSN from your Sentry project, a URL like https://key@errors.example.org/1 (press Enter to leave reporting off)",
    );

    if (Result.isFailure(dsn)) return dsn;

    if (!dsn.success || z.url({ protocol: /^https?$/ }).safeParse(dsn.success).success) return dsn;

    console.log("That is not a URL.");
  }
}

/**
 * Prompts for an optional Sentry DSN, updates `VITE_SENTRY_DSN` for `huia`, and restarts `huia` if installed.
 *
 * @returns Nothing on success, or a `DeployCliError` when input ends, a command fails, or a setting or file the step needs is missing or cannot be read or written.
 */
export async function errorTrackingStep(): Promise<Result.Result<void, DeployCliError>> {
  console.log(`
Huia sends browser errors to the Sentry DSN you paste here. Released images carry no
DSN, so this turns reporting on with your own account and project.

When something breaks, the browser sends:

  - the error message and stack, with email addresses replaced by [email]
  - page URLs without query strings, with Ticket links replaced by /t/:token
  - recent page navigations and network requests, scrubbed the same way
  - the browser and operating system

It never sends who is signed in, cookies, form input or request bodies, and it records
no performance traces, no session replays and no console output.

Released images carry no source maps, so stack traces read as minified code unless you
build your own image with your own Sentry settings, as docs/error-tracking.md describes.
`);

  const enabled = await confirm("Turn on error reporting?", false);

  if (Result.isFailure(enabled)) return Result.fail(enabled.failure);

  const answer = enabled.success ? await askDsn() : Result.succeed("");

  if (Result.isFailure(answer)) return Result.fail(answer.failure);

  const dsn = answer.success;
  const saved = updateServiceEnv("huia", { VITE_SENTRY_DSN: dsn || undefined });

  if (Result.isFailure(saved)) return saved;

  if (installedServices().includes("huia")) {
    const started = await composeUp("huia");

    if (Result.isFailure(started)) return Result.fail(started.failure);
  }

  console.log(dsn ? "Error reporting is on." : "Error reporting is off.");

  return Result.void;
}

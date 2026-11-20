/// <reference types="node" />
import { z } from "zod";
import { composeUp } from "../docker.ts";
import { ask, confirm } from "../prompt.ts";
import { updateServiceEnv } from "../settings.ts";

export async function errorTrackingStep(): Promise<void> {
  const shippedDsn = process.env.HUIA_SENTRY_DSN ?? "";

  console.log(`
Huia can report browser errors so bugs get fixed. When something breaks, the browser sends:

  - the error message and stack, with email addresses replaced by [email]
  - page URLs without query strings, with Ticket links replaced by /t/:token
  - recent page navigations and network requests, scrubbed the same way
  - the browser and operating system

It never sends who is signed in, cookies, form input or request bodies.
${shippedDsn ? "Reports go to the Huia project unless you enter your own Sentry or GlitchTip DSN." : ""}
`);

  if (!(await confirm("Turn on error reporting?", false))) {
    updateServiceEnv("huia", { VITE_SENTRY_DSN: undefined });
    await composeUp("huia");
    console.log("Error reporting is off.");

    return;
  }

  let dsn = "";

  while (!z.url({ protocol: /^https?$/ }).safeParse(dsn).success) {
    dsn = await ask("DSN, a URL like https://key@errors.example.org/1", shippedDsn);
  }

  updateServiceEnv("huia", { VITE_SENTRY_DSN: dsn });
  await composeUp("huia");
  console.log("Error reporting is on.");
}

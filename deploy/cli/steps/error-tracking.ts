/// <reference types="node" />
import { z } from "zod";
import { composeUp, installedServices } from "../docker.ts";
import { ask, confirm } from "../prompt.ts";
import { updateServiceEnv } from "../settings.ts";

async function askDsn(fallback: string): Promise<string> {
  for (;;) {
    const dsn = await ask(
      fallback
        ? "DSN (press Enter for the Huia project's)"
        : "DSN, a URL like https://key@errors.example.org/1 (press Enter to turn reporting off)",
      fallback,
    );

    if (!dsn || z.url({ protocol: /^https?$/ }).safeParse(dsn).success) return dsn;

    console.log("That is not a URL.");
  }
}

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

  const dsn = (await confirm("Turn on error reporting?", false)) ? await askDsn(shippedDsn) : "";

  updateServiceEnv("huia", { VITE_SENTRY_DSN: dsn || undefined });

  if (installedServices().includes("huia")) await composeUp("huia");

  console.log(dsn ? "Error reporting is on." : "Error reporting is off.");
}

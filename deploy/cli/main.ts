/// <reference types="node" />
import { writeFileSync } from "node:fs";
import { deployBackend } from "./convex.ts";
import {
  composeLogs,
  composeUp,
  installedServices,
  pullImage,
  runInImage,
  writeServiceFiles,
} from "./docker.ts";
import { RELEASE_FILE } from "./paths.ts";
import { isFinished, markFinished } from "./progress.ts";
import { closePrompts } from "./prompt.ts";
import { listTags, newestRelease } from "./registry.ts";
import { requireSetting, updateServiceEnv } from "./settings.ts";
import { adminStep } from "./steps/admin.ts";
import { backendStep, convexStep } from "./steps/backend.ts";
import { emailStep } from "./steps/email.ts";
import { errorTrackingStep } from "./steps/error-tracking.ts";
import { signInStep } from "./steps/sign-in.ts";
import { siteStep } from "./steps/site.ts";
import { readRelease, startStep } from "./steps/start.ts";
import { stripeStep } from "./steps/stripe.ts";

type SetupStep = { name: string; title: string; run: () => Promise<void> };

const SETUP_STEPS: readonly SetupStep[] = [
  { name: "site", title: "Choose how people reach Huia", run: siteStep },
  { name: "convex", title: "Create the Convex backend", run: convexStep },
  { name: "backend", title: "Deploy the backend", run: backendStep },
  { name: "admin", title: "Create the first Admin", run: adminStep },
  { name: "start", title: "Start Huia", run: startStep },
  { name: "sign-in", title: "Single sign-on (optional)", run: signInStep },
  { name: "stripe", title: "Stripe payments (optional)", run: stripeStep },
  { name: "email", title: "Email through Resend (optional)", run: emailStep },
  { name: "error-tracking", title: "Error reporting (optional)", run: errorTrackingStep },
];

const USAGE = `Usage: huia <command>

  setup [step]     Set up this server, continuing from the last finished step.
                   Name a step to run it again: ${SETUP_STEPS.map((step) => step.name).join(", ")}
  update [tag]     Move Huia and its backend to a newer release.
  logs [options]   Show container logs. Options pass through to docker compose logs.
  version          Show the installed release and whether a newer one exists.`;

async function setup(only: string | undefined): Promise<void> {
  const steps = only ? SETUP_STEPS.filter((step) => step.name === only) : SETUP_STEPS;

  if (steps.length === 0) throw new Error(`Unknown step ${only}.\n\n${USAGE}`);

  for (const [index, step] of steps.entries()) {
    if (!only && isFinished(step.name)) continue;

    console.log(`\n== ${only ? "" : `${index + 1}/${steps.length} `}${step.title} ==`);
    await step.run();
    markFinished(step.name);
  }

  console.log(only ? `\nFinished ${only}.` : "\nSetup is complete.");
}

async function latestRelease(): Promise<string | null> {
  return newestRelease(await listTags());
}

async function update(requested: string | undefined): Promise<void> {
  const current = readRelease();
  const target = requested ?? (await latestRelease());

  if (!target) throw new Error("No release tags found. Name one: huia update v1.2.3");

  if (target === current) {
    console.log(`Already on ${current}.`);

    return;
  }

  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");

  console.log(`Updating ${current} to ${target}.`);
  await pullImage(target);
  await runInImage(target, ["deploy-backend"], { CONVEX_DEPLOY_KEY: deployKey });
  await runInImage(target, ["write-files"], {});

  writeFileSync(RELEASE_FILE, `${target}\n`);
  updateServiceEnv("huia", { HUIA_TAG: target });

  for (const service of installedServices()) await composeUp(service);

  console.log(`Huia is on ${target}.`);
}

async function version(): Promise<void> {
  const current = readRelease();
  console.log(`Installed: ${current}`);

  const latest = await latestRelease().catch((cause: unknown) => {
    console.log(
      `Could not check for updates: ${cause instanceof Error ? cause.message : String(cause)}`,
    );

    return null;
  });

  if (latest && latest !== current) console.log(`Available: ${latest}. Run: huia update`);
  else if (latest) console.log("This is the newest release.");
}

async function logs(args: readonly string[]): Promise<void> {
  const options = args.length > 0 ? args : ["--follow", "--tail", "100"];

  await Promise.all(installedServices().map((service) => composeLogs(service, options)));
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case "setup":
      return await setup(args[0]);
    case "update":
      return await update(args[0]);
    case "logs":
      return await logs(args);
    case "version":
      return await version();
    case "deploy-backend":
      return await deployBackend(process.env.CONVEX_DEPLOY_KEY ?? "");
    case "write-files":
      for (const service of installedServices()) writeServiceFiles(service);

      return;
    default:
      console.log(USAGE);
      process.exitCode = command && command !== "help" ? 1 : 0;
  }
}

main()
  .then(closePrompts)
  .catch((cause: unknown) => {
    closePrompts();
    console.error(cause instanceof Error ? cause.message : cause);
    process.exit(1);
  });

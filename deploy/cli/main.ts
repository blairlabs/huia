/// <reference types="node" />
import { Match, Result } from "effect";
import { deployBackend } from "./convex.ts";
import {
  composeLogs,
  composeUp,
  installedServices,
  runInImage,
  writeServiceFiles,
} from "./docker.ts";
import { UnknownSetupStepError, type CommandError, type DeployCliError } from "./errors.ts";
import { isFinished, markFinished } from "./progress.ts";
import { closePrompts } from "./prompt.ts";
import { listTags, newerRelease } from "./registry.ts";
import { pullRelease, readRelease, writeRelease } from "./release.ts";
import { requireSetting, updateServiceEnv } from "./settings.ts";
import { adminStep } from "./steps/admin.ts";
import { backendStep, convexStep } from "./steps/backend.ts";
import { emailStep } from "./steps/email.ts";
import { errorTrackingStep } from "./steps/error-tracking.ts";
import { signInStep } from "./steps/sign-in.ts";
import { siteStep } from "./steps/site.ts";
import { startStep } from "./steps/start.ts";
import { IMAGE } from "./paths.ts";
import { stripeStep } from "./steps/stripe.ts";

type SetupStep = {
  name: string;
  title: string;
  run: () => Promise<Result.Result<void, DeployCliError>>;
};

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

async function setup(only: string | undefined): Promise<Result.Result<void, DeployCliError>> {
  const steps = only ? SETUP_STEPS.filter((step) => step.name === only) : SETUP_STEPS;

  if (steps.length === 0) {
    return Result.fail(
      new UnknownSetupStepError({
        operation: "setup",
        reason: "UnknownStep",
        step: only ?? "",
        message: `Unknown step ${only}.\n\n${USAGE}`,
      }),
    );
  }

  for (const [index, step] of steps.entries()) {
    if (!only) {
      const finished = isFinished(step.name);

      if (Result.isFailure(finished)) return Result.fail(finished.failure);

      if (finished.success) continue;
    }

    console.log(`\n== ${only ? "" : `${index + 1}/${steps.length} `}${step.title} ==`);

    const outcome = await step.run();

    if (Result.isFailure(outcome)) return outcome;

    const marked = markFinished(step.name);

    if (Result.isFailure(marked)) return marked;
  }

  console.log(only ? `\nFinished ${only}.` : "\nSetup is complete.");

  return Result.void;
}

async function update(requested: string | undefined): Promise<Result.Result<void, DeployCliError>> {
  const current = readRelease();
  const tag = requested ?? newerRelease(await listTags(), current.tag);

  if (!tag) {
    console.log(`${current.tag} is the newest release.`);

    return Result.void;
  }

  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");

  if (Result.isFailure(deployKey)) return Result.fail(deployKey.failure);

  console.log(`Updating ${current.tag} to ${tag}.`);
  const pulled = await pullRelease(tag);

  if (Result.isFailure(pulled)) return Result.fail(pulled.failure);

  const target = pulled.success;

  if (target.ref === current.ref) {
    console.log(`Already on ${tag}.`);

    return Result.void;
  }

  const deployed = await runInImage(target, ["deploy-backend"], {
    CONVEX_DEPLOY_KEY: deployKey.success,
  });

  if (Result.isFailure(deployed)) return Result.fail(deployed.failure);

  const written = await runInImage(target, ["write-files"], {});

  if (Result.isFailure(written)) return Result.fail(written.failure);

  const saved = updateServiceEnv("huia", { HUIA_IMAGE: IMAGE, HUIA_TAG: target.ref });

  if (Result.isFailure(saved)) return saved;

  for (const service of installedServices()) {
    const started = await composeUp(service);

    if (Result.isFailure(started)) return Result.fail(started.failure);
  }

  writeRelease(target);
  console.log(`Huia is on ${tag}.`);

  return Result.void;
}

async function version(): Promise<void> {
  const current = readRelease();
  console.log(`Installed: ${current.ref}`);

  const latest = await listTags().then(
    (tags) => newerRelease(tags, current.tag),
    (cause: unknown) => {
      console.log(
        `Could not check for updates: ${cause instanceof Error ? cause.message : String(cause)}`,
      );

      return undefined;
    },
  );

  if (latest) console.log(`Available: ${latest}. Run: huia update`);
  else if (latest === null) console.log("This is the newest release.");
}

async function logs(args: readonly string[]): Promise<Result.Result<void, CommandError>> {
  const options = args.length > 0 ? args : ["--follow", "--tail", "100"];

  const outcomes = await Promise.all(
    installedServices().map((service) => composeLogs(service, options)),
  );

  return Result.map(Result.all(outcomes), () => undefined);
}

async function main(): Promise<Result.Result<void, DeployCliError>> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case "setup":
      return await setup(args[0]);
    case "update":
      return await update(args[0]);
    case "logs":
      return await logs(args);
    case "version":
      await version();

      return Result.void;
    case "deploy-backend":
      return await deployBackend(process.env.CONVEX_DEPLOY_KEY ?? "");
    case "write-files":
      for (const service of installedServices()) writeServiceFiles(service);

      return Result.void;
    default:
      console.log(USAGE);
      process.exitCode = command && command !== "help" ? 1 : 0;

      return Result.void;
  }
}

function describe(failure: DeployCliError): string {
  return Match.value(failure).pipe(
    Match.tag("PromptInputEndedError", (ended) => `\n${ended.message}`),
    Match.orElse((other) => other.message),
  );
}

main()
  .then((outcome) => {
    closePrompts();

    if (Result.isFailure(outcome)) {
      console.error(describe(outcome.failure));
      process.exit(1);
    }

    return outcome;
  })
  .catch((cause: unknown) => {
    closePrompts();
    console.error(cause instanceof Error ? cause.message : cause);
    process.exit(1);
  });

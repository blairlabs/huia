/// <reference types="node" />
import { Config, Console, Effect, Option, Redacted, Result, Stdio } from "effect";
import type { Terminal } from "effect";
import { Argument, CliConfig, CliError, Command, Flag, GlobalFlag } from "effect/cli";
import type { Prompt } from "effect/cli";
import type { HttpClient } from "effect/http";
import type { Dns } from "effect/net";
import type { Cloudflare } from "./cloudflare.ts";
import { ConvexCli } from "./convex-cli.ts";
import { Docker, installedServices, writeServiceFiles } from "./docker.ts";
import { TerminalRequiredError } from "./errors.ts";
import type { DeployCliError } from "./errors.ts";
import { exitOnFailure } from "./exit.ts";
import { IMAGE, SERVICES } from "./paths.ts";
import { isFinished, markFinished } from "./progress.ts";
import type { ProviderApi } from "./provider-api.ts";
import { Registry, newerRelease } from "./registry.ts";
import { imageOf, pullRelease, readRelease, writeRelease } from "./release.ts";
import { ServerLock } from "./server-lock.ts";
import { requireSetting, updateServiceEnv } from "./settings.ts";
import { adminStep } from "./steps/admin.ts";
import { backendStep, convexStep } from "./steps/backend.ts";
import { emailStep } from "./steps/email.ts";
import { errorTrackingStep } from "./steps/error-tracking.ts";
import { signInStep } from "./steps/sign-in.ts";
import { siteStep } from "./steps/site.ts";
import { startStep } from "./steps/start.ts";
import { stripeStep } from "./steps/stripe.ts";

type SetupStep = {
  name: string;
  title: string;
  run: Effect.Effect<
    void,
    DeployCliError | Terminal.QuitError,
    | Prompt.Environment
    | Docker
    | ConvexCli
    | Cloudflare
    | ProviderApi
    | HttpClient.HttpClient
    | Dns.Dns
  >;
};

const SETUP_STEPS: readonly SetupStep[] = [
  { name: "site", title: "Choose how people reach Huia", run: siteStep },
  { name: "convex", title: "Create the Convex backend", run: convexStep },
  { name: "backend", title: "Deploy the backend", run: backendStep },
  { name: "admin", title: "Create the first admin", run: adminStep },
  { name: "start", title: "Start Huia", run: startStep },
  { name: "sign-in", title: "Single sign-on (optional)", run: signInStep },
  { name: "stripe", title: "Stripe payments (optional)", run: stripeStep },
  { name: "email", title: "Email through Resend (optional)", run: emailStep },
  { name: "error-tracking", title: "Error reporting (optional)", run: errorTrackingStep },
];

const requireTerminal = Effect.fn(function* (command: TerminalRequiredError["command"]) {
  const stdio = yield* Stdio.Stdio;

  if ((yield* stdio.stdinIsTerminal) && (yield* stdio.stdoutIsTerminal)) return;

  return yield* new TerminalRequiredError({
    operation: "requireTerminal",
    reason: "NotATerminal",
    command,
    message: `Run this in a terminal. Start sudo huia ${command} from an interactive shell, not from a pipe or script.`,
  });
});

/**
 * Interrupts when the terminal closes, for example because an SSH session dropped.
 *
 * `docker run` forwards that `SIGHUP` to the container but leaves its terminal open, and the kernel ignores a signal that a container's first process does not handle. Without this, `setup` would wait for an answer, holding the lock, with nobody able to give one, and `logs` would keep running with nobody reading it.
 */
const untilTerminalCloses = Effect.callback<never>((resume) => {
  const interrupt = () => resume(Effect.interrupt);

  process.once("SIGHUP", interrupt);

  return Effect.sync(() => process.off("SIGHUP", interrupt));
});

const setup = Command.make(
  "setup",
  {
    step: Argument.Literals(
      "step",
      SETUP_STEPS.map((step) => step.name),
    ).pipe(
      Argument.withDescription(
        "Run this step again instead of continuing from the last finished step.",
      ),
      Argument.optional,
    ),
  },
  Effect.fn(
    function* ({ step }) {
      yield* requireTerminal("setup");
      yield* (yield* ServerLock).acquire("setup");

      const only = Option.getOrUndefined(step);
      const steps = only ? SETUP_STEPS.filter((candidate) => candidate.name === only) : SETUP_STEPS;

      for (const [index, current] of steps.entries()) {
        if (!only && (yield* isFinished(current.name))) continue;

        yield* Console.log(
          `\n== ${only ? "" : `${index + 1}/${steps.length} `}${current.title} ==`,
        );
        yield* current.run;
        yield* markFinished(current.name);
      }

      yield* Console.log(only ? `\nFinished ${only}.` : "\nSetup is complete.");
    },
    Effect.scoped,
    Effect.raceFirst(untilTerminalCloses),
  ),
).pipe(Command.withDescription("Set up this server, continuing from the last finished step."));

const update = Command.make(
  "update",
  {
    tag: Argument.String("tag").pipe(
      Argument.withDescription("Release to move to. Defaults to the newest release."),
      Argument.optional,
    ),
  },
  Effect.fn(function* ({ tag: requested }) {
    yield* requireTerminal("update");
    yield* (yield* ServerLock).acquire("update");

    const current = yield* readRelease();

    const registry = yield* Registry;

    const tag =
      Option.getOrUndefined(requested) || newerRelease(yield* registry.listTags, current.tag);

    if (!tag) {
      yield* Console.log(`${current.tag} is the newest release.`);

      return;
    }

    const deployKey = yield* requireSetting("CONVEX_DEPLOY_KEY");

    yield* Console.log(`Updating ${current.tag} to ${tag}.`);

    const target = yield* pullRelease(tag);

    if (target.ref === current.ref) {
      yield* Console.log(`Already on ${tag}.`);

      return;
    }

    const docker = yield* Docker;
    const image = imageOf(target);
    const services = yield* installedServices;

    yield* docker.runInImage(image, ["deploy-backend"], { CONVEX_DEPLOY_KEY: deployKey });
    yield* docker.runInImage(image, ["write-files"], {});
    yield* updateServiceEnv("huia", { HUIA_IMAGE: IMAGE, HUIA_TAG: target.ref });

    for (const service of services) yield* docker.composeUp(service);

    yield* writeRelease(target);
    yield* Console.log(`Huia is on ${tag}.`);
  }, Effect.scoped),
).pipe(Command.withDescription("Move Huia and its backend to a newer release."));

const logs = Command.make(
  "logs",
  {
    service: Argument.Literals("service", SERVICES).pipe(
      Argument.withDescription("Show only this service. Defaults to every installed service."),
      Argument.optional,
    ),
    tail: Flag.Int("tail").pipe(
      Flag.withDescription("Number of lines to show from the end of each log."),
      Flag.withDefault(100),
    ),
    follow: Flag.Boolean("follow").pipe(
      Flag.withDescription("Keep showing new lines as they arrive. Use --no-follow to stop."),
      Flag.withDefault(true),
    ),
  },
  Effect.fn(function* ({ service, tail, follow }) {
    const docker = yield* Docker;
    const services = Option.isSome(service) ? [service.value] : yield* installedServices;

    const outcomes = yield* Effect.forEach(
      services,
      (name) => Effect.result(docker.composeLogs(name, { tail, follow })),
      { concurrency: "unbounded" },
    );

    yield* Effect.fromResult(Result.all(outcomes));
  }, Effect.raceFirst(untilTerminalCloses)),
).pipe(Command.withDescription("Show container logs."));

const version = Command.make(
  "version",
  {},
  Effect.fn(function* () {
    const current = yield* readRelease();

    yield* Console.log(`Installed: ${current.ref}`);

    const tags = yield* Effect.result(Registry.use((registry) => registry.listTags));

    if (Result.isFailure(tags)) {
      yield* Console.log(`Could not check for updates: ${tags.failure.message}`);

      return;
    }

    const latest = newerRelease(tags.success, current.tag);

    yield* Console.log(
      latest ? `Available: ${latest}. Run: huia update` : "This is the newest release.",
    );
  }),
).pipe(Command.withDescription("Show the installed release and whether a newer one exists."));

const deployBackendCommand = Command.make(
  "deploy-backend",
  {},
  Effect.fn(function* () {
    const deployKey = yield* Config.Redacted("CONVEX_DEPLOY_KEY").pipe(
      Config.withDefault(Redacted.make("")),
      Effect.catchTag("ConfigError", Effect.die),
    );

    const convex = yield* ConvexCli;

    yield* convex.deployBackend(deployKey);
  }),
).pipe(Command.unlisted);

const writeFiles = Command.make("write-files", {}, () =>
  Effect.flatMap(installedServices, (services) =>
    Effect.forEach(services, writeServiceFiles, { discard: true }),
  ),
).pipe(Command.unlisted);

const help = Command.make("help", {}, () =>
  Effect.fail(new CliError.ShowHelp({ commandPath: ["huia"], errors: [] })),
).pipe(Command.unlisted);

const huia = Command.make("huia").pipe(
  Command.withDescription("Set up, update and inspect this Huia server."),
  Command.withSubcommands([setup, update, logs, version, help, deployBackendCommand, writeFiles]),
);

/**
 * Runs the `huia` command named by the process arguments; `--help` is its only built-in flag.
 *
 * @returns Nothing on success, `CliExit` after printing an expected failure, `CliError` after printing the usage for arguments it cannot parse, or an interruption when the user quits a prompt.
 */
export const runHuia = Command.run(huia, { version: "" }).pipe(
  exitOnFailure,
  Effect.provideService(CliConfig.CliConfig, CliConfig.make({ builtIns: [GlobalFlag.Help] })),
);

import path from "node:path";
import { BunServices } from "@effect/platform-bun";
import { Clock, Effect, FileSystem, Layer, Path, Result } from "effect";
import type { Terminal } from "effect";
import type { Prompt } from "effect/cli";
import type { HttpClient } from "effect/http";
import { Dns } from "effect/net";
import type { NetAddress } from "effect/net";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock, TestConsole, TestTerminal } from "effect/testing";
import { beforeEach, vi } from "vite-plus/test";
import { cloudflareLayerWithoutDependencies, cloudflareTestLayer } from "../cloudflare.ts";
import type { Cloudflare } from "../cloudflare.ts";
import { recordCommands } from "../commands-test-helper.ts";
import type { SpawnedCommand } from "../commands-test-helper.ts";
import type { ConvexCli } from "../convex-cli.ts";
import type { Docker } from "../docker.ts";
import type { DeployCliError } from "../errors.ts";
import { emptyDirectory, filesLayer, runFiles, tempDirectory } from "../files-test-helper.ts";
import { answerRequests, bunConnectionRefused } from "../http-test-helper.ts";
import { providerApiLayerWithoutDependencies, providerApiTestLayer } from "../provider-api.ts";
import type { ProviderApi } from "../provider-api.ts";
import type { RunResult } from "../run.ts";

/** Temporary `HUIA_ROOT` of a step test, emptied before each test. Import the step itself dynamically, after this module has set it. */
export const root = await tempDirectory("huia-step-");

vi.stubEnv("HUIA_ROOT", root);

const { convexCliLayerWithoutDependencies, convexCliTestLayer } = await import("../convex-cli.ts");

const { dockerLayerWithoutDependencies, dockerTestLayer } = await import("../docker.ts");

beforeEach(async () => {
  await emptyDirectory(root);
});

/** What a step finds on the server and outside it. Anything left out is the service's test Layer. */
export type StepScenario = {
  /** Keys typed at the prompts, with `\n` as Enter; the step quits when it asks for more. */
  readonly input?: string;
  /** Files under `root`, by relative path. A file at `caddy` or `.env/x` makes the path above or below it unreadable. */
  readonly files?: Readonly<Record<string, string>>;
  /** Runs the real `Docker` and `ConvexCli` on scripted processes: the result of each command, or `"missing"` when none can start. */
  readonly commands?: ((command: SpawnedCommand) => Partial<RunResult>) | "missing";
  /** Runs the real `Cloudflare` and `ProviderApi` on scripted HTTP; without it no host can be reached. */
  readonly http?: (request: Request) => Response;
  /** `Dns` that answers lookups; without it no name exists. */
  readonly dns?: Layer.Layer<Dns.Dns, NetAddress.NetAddressError>;
};

type StepServices =
  | Prompt.Environment
  | FileSystem.FileSystem
  | Path.Path
  | Docker
  | ConvexCli
  | Cloudflare
  | ProviderApi
  | HttpClient.HttpClient
  | Dns.Dns;

/** Starts a program that does not exist in place of every command, so each fails as an uninstalled one does. */
const missingCommands = Layer.effect(
  ChildProcessSpawner.ChildProcessSpawner,
  Effect.map(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
    ChildProcessSpawner.make(() => spawner.spawn(ChildProcess.make("huia-missing-command"))),
  ),
).pipe(Layer.provide(BunServices.layer));

function commandLayers(commands: StepScenario["commands"]) {
  if (commands === undefined) return Layer.merge(dockerTestLayer, convexCliTestLayer);

  const processes =
    commands === "missing"
      ? Layer.merge(missingCommands, Path.layer)
      : recordCommands(commands).layer;

  return Layer.merge(dockerLayerWithoutDependencies, convexCliLayerWithoutDependencies).pipe(
    Layer.provide(processes),
  );
}

const writeFiles = Effect.fnUntraced(function* (files: NonNullable<StepScenario["files"]>) {
  const fs = yield* FileSystem.FileSystem;

  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);

    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, text);
  }
});

/** Moves the test clock on a second at a time while the step waits on it, so slow file access does not count as waiting. */
const passTime = TestClock.withLive(Effect.sleep("1 millis")).pipe(
  Effect.andThen(
    TestClock.testClockWith((clock) =>
      clock.stateUnsafe().sleeps.length > 0 ? clock.adjust("1 second") : Effect.void,
    ),
  ),
  Effect.forever,
);

/**
 * Runs `step` in `scenario`, with waits passing without delay.
 *
 * @returns The step's outcome, how many seconds it waited, the requests it sent, and what it printed (`stdout`) and asked (`terminal`).
 */
export async function runStep<A, E>(
  step: Effect.Effect<A, E, StepServices>,
  { input = "", files = {}, commands, http, dns = Dns.layerStatic({}) }: StepScenario = {},
) {
  await runFiles(writeFiles(files));

  const network = answerRequests((request) => {
    if (http) return http(request);

    throw bunConnectionRefused();
  });

  const providers = http
    ? Layer.merge(cloudflareLayerWithoutDependencies, providerApiLayerWithoutDependencies).pipe(
        Layer.provide(network.layer),
      )
    : Layer.merge(cloudflareTestLayer, providerApiTestLayer);

  return await Effect.runPromise(
    Effect.gen(function* () {
      yield* TestTerminal.inputText(input);

      const [outcome, finishedAt] = yield* Effect.raceFirst(
        Effect.zip(Effect.result(step), Clock.currentTimeMillis),
        passTime,
      );

      return {
        outcome,
        seconds: finishedAt / 1000,
        sent: network.sent.map(({ method, url }) => `${method} ${url}`),
        stdout: (yield* TestConsole.logLines).join("\n"),
        terminal: (yield* TestTerminal.output).join(""),
      };
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestClock.layer(),
          TestConsole.layer,
          TestTerminal.layer(),
          filesLayer,
          network.layer,
          commandLayers(commands),
          providers,
          dns,
        ),
      ),
    ),
  );
}

type StepError = DeployCliError | Terminal.QuitError;

/**
 * Lists a scenario for every failure `step` can return. A failure added to the step is a type error here until it has a scenario.
 *
 * @returns The tag and scenario pairs, for `test.each`.
 */
export function failureScenarios<E extends StepError>(
  _step: Effect.Effect<void, E, StepServices>,
  scenarios: { readonly [Tag in E["_tag"]]: StepScenario },
): [string, StepScenario][] {
  return Object.entries<StepScenario>(scenarios);
}

/** Runs `step` in `scenario` and returns the tag of its failure, or `null` when it succeeds. */
export async function failureOf<E extends StepError>(
  step: Effect.Effect<void, E, StepServices>,
  scenario: StepScenario,
) {
  const { outcome } = await runStep(step, scenario);

  return Result.isFailure(outcome) ? outcome.failure._tag : null;
}

/** A settings file with every setting the steps read, on a Cloudflare Tunnel. */
export const SETTINGS = [
  "HUIA_APP_URL=https://events.example.org",
  "HUIA_SITE=cloudflared",
  "CONVEX_DEPLOY_KEY=prod:key",
  "CONVEX_URL=https://test.convex.cloud",
  "CONVEX_SITE_URL=https://test.convex.site",
  "AUTH_PROXY_SECRET=secret",
].join("\n");

/** `SETTINGS` with a line typed by hand that cannot be written back, so any step that saves a setting fails. */
export const UNSAVEABLE_SETTINGS = `${SETTINGS}\nNOTE=it's "here"`;

/** Scenario files whose settings file cannot be read. */
export const UNREADABLE_SETTINGS = { ".env/x": "" };

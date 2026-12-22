/// <reference types="node" />
import path from "node:path";
import { BunServices } from "@effect/platform-bun";
import { Context, Effect, Layer, Redacted, Result } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { z } from "zod";
import { formatDotenvValue } from "./dotenv.ts";
import type { EnvChanges } from "./dotenv.ts";
import type {
  CommandError,
  CommandOutputError,
  CommandSpawnError,
  DotenvValueError,
} from "./errors.ts";
import { APP_DIR } from "./paths.ts";
import { parseCommandOutput, run, runChecked } from "./run.ts";
import type { RunOptions, RunResult } from "./run.ts";

const CONVEX_BIN = path.join(APP_DIR, "node_modules/.bin/convex");

const BACKEND_HINT = "Check that the backend is up to date, then run the command again.";

const urlsSchema = z.object({ cloudUrl: z.url(), siteUrl: z.url() });

const jwksSchema = z
  .array(z.looseObject({ id: z.string(), publicKey: z.string(), privateKey: z.string() }))
  .min(1);

/** The Convex CLI installed in `APP_DIR`. */
export interface IConvexCli {
  /**
   * Runs the Convex CLI with `args` as the signed-in user, capturing stdout when `capture` is set.
   *
   * @returns The captured output and exit code, including a non-zero one, or `CommandSpawnError` when the CLI cannot start.
   */
  readonly run: (
    args: readonly string[],
    options?: Pick<RunOptions, "capture">,
  ) => Effect.Effect<RunResult, CommandSpawnError>;

  /**
   * Deploys Convex backend functions and schema using `deployKey`, skipping typecheck and codegen.
   *
   * @returns Nothing on success, or `CommandError` when `convex deploy` cannot run or fails.
   */
  readonly deployBackend: (deployKey: Redacted.Redacted) => Effect.Effect<void, CommandError>;

  /**
   * Sets each defined entry in `values` on the Convex deployment, skipping `undefined` values.
   *
   * @returns Nothing on success, `DotenvValueError` when a value cannot be formatted for the Convex CLI, or `CommandError` when `convex env set` cannot run or fails.
   */
  readonly setEnv: (
    deployKey: string,
    values: EnvChanges,
  ) => Effect.Effect<void, CommandError | DotenvValueError>;

  /**
   * Reads the trimmed value of environment variable `name` from the Convex deployment.
   *
   * @returns The trimmed value, or `CommandError` when `convex env get` cannot run or fails.
   */
  readonly readEnv: (deployKey: string, name: string) => Effect.Effect<string, CommandError>;

  /**
   * Queries `setup:deploymentUrls` on the Convex deployment for its cloud and site URLs.
   *
   * @returns The cloud and site URLs, `CommandError` when `convex run` cannot run or fails, or `CommandOutputError` when its output is not the expected JSON.
   */
  readonly readDeploymentUrls: (
    deployKey: string,
  ) => Effect.Effect<z.infer<typeof urlsSchema>, CommandError | CommandOutputError>;

  /**
   * Fetches and JSON-serialises the non-empty JWKS array from `authKeys:getLatestJwks`.
   *
   * @returns The serialised JWKS, `CommandError` when `convex run` cannot run or fails, or `CommandOutputError` when its output is not a non-empty JWKS array.
   */
  readonly readLatestJwks: (
    deployKey: string,
  ) => Effect.Effect<string, CommandError | CommandOutputError>;
}

/** Effect service wrapping the Convex CLI for the deploy CLI. */
export class ConvexCli extends Context.Service<ConvexCli, IConvexCli>()("huia/ConvexCli") {}

/** Builds the `ConvexCli` service that runs the installed `convex` binary as a child process. */
export const makeConvexCli = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const withKey = (
    deployKey: string,
    args: readonly string[],
    options?: Pick<RunOptions, "capture" | "input">,
  ) =>
    runChecked(CONVEX_BIN, args, {
      ...options,
      cwd: APP_DIR,
      env: { CONVEX_DEPLOY_KEY: deployKey },
    }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));

  return ConvexCli.of({
    run: Effect.fn("ConvexCli.run")(function* (args, options) {
      return yield* run(CONVEX_BIN, args, { ...options, cwd: APP_DIR }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      );
    }),
    deployBackend: Effect.fn("ConvexCli.deployBackend")(function* (deployKey) {
      yield* withKey(Redacted.value(deployKey), [
        "deploy",
        "--typecheck",
        "disable",
        "--codegen",
        "disable",
      ]);
    }),
    setEnv: Effect.fn("ConvexCli.setEnv")(function* (deployKey, values) {
      const lines = yield* Effect.fromResult(
        Result.all(
          Object.entries(values).flatMap(([name, value]) =>
            value === undefined
              ? []
              : [Result.map(formatDotenvValue(value), (formatted) => `${name}=${formatted}`)],
          ),
        ),
      );

      yield* withKey(deployKey, ["env", "set", "--force"], {
        input: `${lines.join("\n")}\n`,
        capture: true,
      });
    }),
    readEnv: Effect.fn("ConvexCli.readEnv")(function* (deployKey, name) {
      const { stdout } = yield* withKey(deployKey, ["env", "get", name], { capture: true });

      return stdout.trim();
    }),
    readDeploymentUrls: Effect.fn("ConvexCli.readDeploymentUrls")(function* (deployKey) {
      const { stdout } = yield* withKey(deployKey, ["run", "setup:deploymentUrls"], {
        capture: true,
      });

      return yield* Effect.fromResult(
        parseCommandOutput(
          "readDeploymentUrls",
          "convex run setup:deploymentUrls",
          stdout,
          urlsSchema,
          BACKEND_HINT,
        ),
      );
    }),
    readLatestJwks: Effect.fn("ConvexCli.readLatestJwks")(function* (deployKey) {
      const { stdout } = yield* withKey(deployKey, ["run", "authKeys:getLatestJwks"], {
        capture: true,
      });

      const jwks = yield* Effect.fromResult(
        parseCommandOutput(
          "readLatestJwks",
          "convex run authKeys:getLatestJwks",
          stdout,
          jwksSchema,
          BACKEND_HINT,
        ),
      );

      return JSON.stringify(jwks);
    }),
  });
});

/** `ConvexCli` Layer built by `makeConvexCli`; it needs a `ChildProcessSpawner`. */
export const convexCliLayerWithoutDependencies = Layer.effect(ConvexCli, makeConvexCli);

/** Production `ConvexCli` Layer that spawns processes with Bun. */
export const convexCliLayer = convexCliLayerWithoutDependencies.pipe(
  Layer.provide(BunServices.layer),
);

/** `ConvexCli` Layer for one deployment that keeps its environment variables in memory; every command succeeds and `run` prints nothing. */
export const convexCliTestLayer = Layer.sync(ConvexCli, () => {
  const env = new Map<string, string>();

  return {
    run: () => Effect.succeed({ code: 0, stdout: "", stderr: "" }),
    deployBackend: () => Effect.void,
    setEnv: (_deployKey, values) =>
      Effect.sync(() => {
        for (const [name, value] of Object.entries(values)) {
          if (value !== undefined) env.set(name, value);
        }
      }),
    readEnv: (_deployKey, name) => Effect.sync(() => env.get(name) ?? ""),
    readDeploymentUrls: () =>
      Effect.succeed({
        cloudUrl: "https://test.convex.cloud",
        siteUrl: "https://test.convex.site",
      }),
    readLatestJwks: () =>
      Effect.succeed(JSON.stringify([{ id: "test", publicKey: "{}", privateKey: "{}" }])),
  };
});

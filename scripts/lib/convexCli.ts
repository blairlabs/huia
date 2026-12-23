/// <reference types="node" />
import { parseEnv } from "node:util";
import { NodeServices } from "@effect/platform-node";
import { Console, Context, Data, Effect, FileSystem, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import {
  CONVEX_BIN,
  ROOT,
  configuredDeployment,
  convexProcessEnv,
  convexTempOverride,
  moveLocalBackendOffTakenPorts,
} from "./convex.ts";
import type { ConvexTarget } from "./convex.ts";
import { dieWithErrno } from "./errno.ts";
import { runCommand } from "./runCommand.ts";

/** Failure returned when the Convex CLI cannot be started or exits non-zero. */
export class ConvexCommandError extends Data.TaggedError("ConvexCommandError")<{
  readonly operation: "runConvex";
  readonly reason: "MissingExecutable" | "SpawnFailed" | "NonZeroExit";
  readonly args: readonly string[];
  readonly exitCode: number | null;
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** `input` is sent on stdin; `quiet` keeps the CLI's stderr off the terminal. */
type RunOptions = { readonly input?: string; readonly quiet?: boolean };

/** The project's own Convex CLI, run against a `ConvexTarget`. */
export interface IConvexCli {
  /**
   * Runs the CLI with `args` under an isolated temporary directory, cleaning up leftover processes afterwards.
   *
   * @returns The CLI's stdout, or `ConvexCommandError` when the CLI is missing, cannot start, or exits non-zero.
   */
  readonly run: (
    target: ConvexTarget,
    args: readonly string[],
    options?: RunOptions,
  ) => Effect.Effect<string, ConvexCommandError>;

  /**
   * Updates the environment variables on `target` whose current values differ from `values`.
   *
   * @returns The changed variable names, or `ConvexCommandError` when any Convex CLI call fails.
   */
  readonly syncEnv: (
    target: ConvexTarget,
    values: Readonly<Record<string, string>>,
  ) => Effect.Effect<string[], ConvexCommandError>;
}

/** Effect service wrapping the Convex CLI for scripts. */
export class ConvexCli extends Context.Service<ConvexCli, IConvexCli>()("huia/scripts/ConvexCli") {}

function changedEnv(
  current: Record<string, string | undefined>,
  desired: Readonly<Record<string, string>>,
): [name: string, value: string][] {
  return Object.entries(desired).filter(([name, value]) => current[name] !== value);
}

function formatDotenvValue(value: string): string | null {
  if (value === "") return '""';

  if (value.includes("\n") || value.includes("\r")) return null;

  if (isDotenvUnquoted(value)) return value;

  if (!value.includes("'")) return `'${value}'`;

  if (!value.includes('"') && !value.includes(String.raw`\n`) && !value.includes(String.raw`\r`)) {
    return `"${value}"`;
  }

  return null;
}

function isDotenvUnquoted(value: string): boolean {
  if (value.length === 0 || value !== value.trim()) return false;

  if (/[\r\n#]/.test(value)) return false;

  return !/^(['"`])[\s\S]*\1$/.test(value);
}

/** Builds the `ConvexCli` service that runs the installed `convex` binary as a child process. */
export const makeConvexCli = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const spawn = (...command: Parameters<typeof runCommand>) =>
    runCommand(...command).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );

  const makeTempDirectory = (target: ConvexTarget) =>
    Effect.acquireRelease(
      fs
        .makeTempDirectory({
          directory: target.kind === "local" ? convexTempOverride() : undefined,
          prefix: "huia-convex-",
        })
        .pipe(Effect.catchTag("PlatformError", dieWithErrno)),
      (tempDir) =>
        spawn("pkill", ["-TERM", "-f", tempDir]).pipe(
          Effect.ignore,
          Effect.andThen(fs.remove(tempDir, { recursive: true, force: true })),
          Effect.catchTag("PlatformError", dieWithErrno),
        ),
    );

  const run: IConvexCli["run"] = Effect.fn("ConvexCli.run")(function* (
    target,
    args,
    { input, quiet = false } = {},
  ) {
    const tempDir = yield* makeTempDirectory(target);

    const { code, stderr, stdout } = yield* spawn(CONVEX_BIN, args, {
      cwd: ROOT,
      env: { ...convexProcessEnv(target), TMPDIR: tempDir },
      input,
      onStderr: quiet ? undefined : (chunk) => process.stderr.write(chunk),
    }).pipe(
      Effect.catchTag("CommandSpawnError", (cause) => {
        const missing = cause.reason === "MissingExecutable";

        return Effect.fail(
          new ConvexCommandError({
            operation: "runConvex",
            reason: missing ? "MissingExecutable" : "SpawnFailed",
            args,
            exitCode: null,
            message: missing
              ? `Convex CLI not found at ${CONVEX_BIN}. Run pnpm install and retry.`
              : `convex ${args.join(" ")} could not be started: ${cause.message}`,
            cause,
          }),
        );
      }),
    );

    if (code !== 0) {
      return yield* new ConvexCommandError({
        operation: "runConvex",
        reason: "NonZeroExit",
        args,
        exitCode: code,
        message: [
          `convex ${args.join(" ")} exited with ${code}`,
          stderr.trim(),
          "Fix what the Convex CLI reported, then run the command again.",
        ]
          .filter(Boolean)
          .join("\n"),
      });
    }

    return stdout;
  }, Effect.scoped);

  return ConvexCli.of({
    run,
    syncEnv: Effect.fn("ConvexCli.syncEnv")(function* (target, values) {
      const listed = yield* run(target, ["env", "list", "--include-values"], { quiet: true });
      const changed = changedEnv(parseEnv(listed), values);
      const lines: string[] = [];
      const raw: [name: string, value: string][] = [];

      for (const [name, value] of changed) {
        const formatted = formatDotenvValue(value);

        if (formatted === null) raw.push([name, value]);
        else lines.push(`${name}=${formatted}`);
      }

      if (lines.length > 0) {
        yield* run(target, ["env", "set", "--force"], {
          input: `${lines.join("\n")}\n`,
          quiet: true,
        });
      }

      for (const [name, value] of raw) {
        yield* run(target, ["env", "set", name], { input: `${value}\n`, quiet: true });
      }

      return changed.map(([name]) => name);
    }),
  });
});

/** `ConvexCli` Layer built by `makeConvexCli`; it needs a `ChildProcessSpawner` and `FileSystem`. */
export const convexCliLayerWithoutDependencies = Layer.effect(ConvexCli, makeConvexCli);

/** Production `ConvexCli` Layer that spawns processes with Node. */
export const convexCliLayer = convexCliLayerWithoutDependencies.pipe(
  Layer.provide(NodeServices.layer),
);

/** `ConvexCli` Layer for one deployment that keeps its environment variables in memory; `run` succeeds and prints nothing. */
export const convexCliTestLayer = Layer.sync(ConvexCli, () => {
  const env: Record<string, string> = {};

  return {
    run: () => Effect.succeed(""),
    syncEnv: (_target, values) =>
      Effect.sync(() => {
        const changed = changedEnv(env, values);

        for (const [name, value] of changed) env[name] = value;

        return changed.map(([name]) => name);
      }),
  };
});

/**
 * Move configured local backends off conflicting ports, or create a local backend when none is configured.
 *
 * @returns `true` only after running setup for an unconfigured local target, otherwise `false`; `ConvexLocalConfigError` when the backend config or `.env.local` cannot be read or written, `PortProbeError` when a port cannot be tested, or `ConvexCommandError` when setup fails.
 */
export const ensureLocalDeployment = Effect.fn("ensureLocalDeployment")(function* (
  target: ConvexTarget,
) {
  if (target.kind !== "local") return false;

  if (yield* configuredDeployment()) {
    yield* moveLocalBackendOffTakenPorts();

    return false;
  }

  const convex = yield* ConvexCli;
  yield* Console.log("Creating a local Convex backend for this checkout…");
  yield* convex.run(target, ["dev", "--once", "--typecheck", "disable"]);

  return true;
});

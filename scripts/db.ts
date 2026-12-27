/// <reference types="node" />
import path from "node:path";
import { Console, Data, Effect, Layer, Result } from "effect";
import { Command } from "effect/cli";
import { FetchHttpClient } from "effect/http";
import { parseJson } from "../shared/json.ts";
import { resetStripeEmulator } from "./emulators/stripe/reset.ts";
import { exitWith, runCommandLine, runScript } from "./lib/cli.ts";
import { ROOT, readConvexTarget } from "./lib/convex.ts";
import { ConvexCli, convexCliLayer, ensureLocalDeployment } from "./lib/convexCli.ts";
import { isRecord } from "./lib/json.ts";
import { acquireMachineLock } from "./lib/machineLock.ts";
import { runCommand } from "./lib/runCommand.ts";

class LocalDatabaseError extends Data.TaggedError("LocalDatabaseError")<{
  readonly operation: "waitForTurn" | "localBackend" | "seedDatabase";
  readonly reason: "NoGitDirectory" | "CloudTarget" | "InvalidOutput";
  readonly message: string;
  readonly cause?: unknown;
}> {}

const PUSH_ARGS = ["--push", "--typecheck", "disable"];

/**
 * Waits for database commands in the repository's other worktrees to finish. Two backends starting at once can pick the same port, and one worktree then talks to the other's backend, which refuses its key.
 *
 * The lock is in the Git directory all worktrees share, because some agents get a temporary directory of their own.
 */
const waitForTurn = Effect.gen(function* () {
  const { code, stdout, stderr } = yield* runCommand(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { cwd: ROOT },
  );

  if (code !== 0) {
    return yield* new LocalDatabaseError({
      operation: "waitForTurn",
      reason: "NoGitDirectory",
      message: `The Git directory of ${ROOT} could not be found. ${stderr.trim()}`,
    });
  }

  yield* acquireMachineLock(path.join(stdout.trim(), "huia-database.lock"), ROOT, (holder) => {
    console.log(
      `Waiting for the database command in ${holder.label} (pid ${holder.pid}) to finish.`,
    );
  });
});

/**
 * Finds or creates the local backend for `db:<command>`.
 *
 * @returns The target, and the arguments that push the code first unless creating the backend already did. Fails with `LocalDatabaseError` for a cloud target, or with the failures of `ensureLocalDeployment`.
 */
const localBackend = Effect.fnUntraced(function* (command: "seed" | "reset") {
  const target = yield* readConvexTarget();

  if (target.kind !== "local") {
    return yield* new LocalDatabaseError({
      operation: "localBackend",
      reason: "CloudTarget",
      message: `db:${command} only runs against a local Convex backend; .env.local targets ${target.deployment}.`,
    });
  }

  const created = yield* ensureLocalDeployment(target);

  return { target, pushArgs: created ? [] : PUSH_ARGS };
});

type LocalBackend = Effect.Success<ReturnType<typeof localBackend>>;

const seedDatabase = Effect.fnUntraced(function* ({ target, pushArgs }: LocalBackend) {
  const convex = yield* ConvexCli;
  const parsed = parseJson(yield* convex.run(target, ["run", "dev/seed:seed", ...pushArgs]));

  if (Result.isFailure(parsed)) {
    return yield* new LocalDatabaseError({
      operation: "seedDatabase",
      reason: "InvalidOutput",
      message: `dev/seed:seed printed output that is not JSON. ${parsed.failure.message}`,
      cause: parsed.failure,
    });
  }

  const seeded = isRecord(parsed.success) && parsed.success.seeded === true;
  yield* Console.log(seeded ? "Seeded local database." : "Local database already seeded.");
});

const seed = Command.make(
  "seed",
  {},
  Effect.fn(function* () {
    yield* waitForTurn;
    yield* seedDatabase(yield* localBackend("seed"));
  }, Effect.scoped),
).pipe(Command.withDescription("Seed the local database unless it already is."));

const reset = Command.make(
  "reset",
  {},
  Effect.fn(function* () {
    yield* waitForTurn;
    const convex = yield* ConvexCli;
    const { target, pushArgs } = yield* localBackend("reset");

    yield* convex.run(target, ["run", "dev/seed:reset", ...pushArgs]);
    yield* resetStripeEmulator();
    yield* Console.log("Local database and Stripe emulator reset.");
    yield* seedDatabase({ target, pushArgs: [] });
  }, Effect.scoped),
).pipe(Command.withDescription("Empty the local database and Stripe emulator, then seed again."));

const db = Command.make("db").pipe(
  Command.withDescription("Manage the local development database."),
  Command.withSubcommands([seed, reset]),
);

runScript(
  runCommandLine(db).pipe(
    Effect.provide(Layer.merge(convexCliLayer, FetchHttpClient.layer)),
    Effect.catchTags({
      LocalDatabaseError: exitWith(1),
      ConvexLocalConfigError: exitWith(1),
      ConvexCommandError: exitWith(1),
      PortProbeError: exitWith(1),
      CommandSpawnError: exitWith(1),
      LockReadError: exitWith(1),
      LockWriteError: exitWith(1),
      StripeEmulatorResetError: exitWith(1),
    }),
  ),
);

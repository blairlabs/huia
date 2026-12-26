/// <reference types="node" />
import { getPriority, setPriority } from "node:os";
import path from "node:path";
import { Console, Effect, Result } from "effect";
import { CliExit, exitWith, exitWithRecordedCode, runScript } from "./lib/cli.ts";
import { MACHINE_LOCK_HELD_ENV, MACHINE_LOCK_PATH, acquireMachineLock } from "./lib/machineLock.ts";
import { runInForeground } from "./lib/runCommand.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

/** Niceness for the command, so the editor, agents and dev servers stay responsive while it runs. Children inherit it. */
const NICENESS = 10;

/** Raises this process's niceness to `NICENESS`, never lowering one already higher, which would need privileges. A platform that refuses leaves it as it was: the lock, not the niceness, is what keeps memory in bounds. */
function lowerPriority(): void {
  void Result.try(() => setPriority(Math.max(getPriority(), NICENESS)));
}

/**
 * Runs `command` with `args` in this terminal at lower priority, once it holds the machine lock that `pnpm check:changed` also takes, and records its exit code. A command started while its parent holds the lock runs at once, as waiting would deadlock.
 *
 * @returns Nothing once the command exits, `LockReadError` or `LockWriteError` when the lock cannot be taken, or `CommandSpawnError` when the command could not be started.
 */
const runHeavy = Effect.fn("runHeavy")(function* (
  command: string,
  args: ReadonlyArray<string>,
  { lockHeld, env }: { readonly lockHeld: boolean; readonly env: NodeJS.ProcessEnv },
) {
  const commandLine = [command, ...args].join(" ");

  if (!lockHeld) {
    yield* acquireMachineLock(MACHINE_LOCK_PATH, `${commandLine} in ${ROOT}`, (holder) => {
      console.error(
        `run-heavy: waiting for ${holder.label} (pid ${holder.pid}); two at once exhaust memory.`,
      );
    });
  }

  yield* Effect.sync(lowerPriority);

  yield* runInForeground(command, args, { env });
}, Effect.scoped);

/** The command and its arguments. This script is not an `effect/cli` command because a command rejects flags it does not define, and every flag here belongs to the wrapped command. */
const [command, ...args] = process.argv.slice(2);

/** Whether a parent already holds the machine lock, read before the program starts, as is the environment the command gets: this one, marked as holding the lock. */
const lockHeld = process.env[MACHINE_LOCK_HELD_ENV] !== undefined;
const env = { ...process.env, [MACHINE_LOCK_HELD_ENV]: "1" };

const exitWithFailure = ({ message }: { readonly message: string }) =>
  exitWith(1)({ message: `run-heavy: ${message}` });

runScript(
  command === undefined
    ? Effect.andThen(
        Console.error("Usage: node scripts/run-heavy.ts <command> [args...]"),
        Effect.fail(new CliExit({ exitCode: 2 })),
      )
    : runHeavy(command, args, { lockHeld, env }).pipe(
        Effect.catchTags({
          CommandSpawnError: exitWithFailure,
          LockReadError: exitWithFailure,
          LockWriteError: exitWithFailure,
        }),
      ),
  { teardown: exitWithRecordedCode },
);

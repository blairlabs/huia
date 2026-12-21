import { BunServices } from "@effect/platform-bun";
import { Effect, Fiber } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { expect, test } from "vite-plus/test";
import { CommandFailedError, CommandSpawnError } from "./errors.ts";
import { recordCommands } from "./commands-test-helper.ts";
import { fileExists, readFile, tempDirectory } from "./files-test-helper.ts";
import { run, runChecked } from "./run.ts";

function spawning<A, E>(program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>) {
  return Effect.runPromise(Effect.provide(program, BunServices.layer));
}

test("a command that is not installed comes back as a classified spawn failure", async () => {
  const failure = await spawning(Effect.flip(run("huia-no-such-command", [])));

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure).toMatchObject({
    reason: "NotFound",
    command: "huia-no-such-command",
    cause: { code: "ENOENT" },
  });
  expect(failure.message).toContain("because it is not installed or not on PATH");
});

test("a command that exits non-zero keeps its exit code and stderr in the failure", async () => {
  const failure = await spawning(Effect.flip(runChecked("sh", ["-c", "echo broken >&2; exit 3"])));

  expect(failure).toBeInstanceOf(CommandFailedError);
  expect(failure).toMatchObject({
    command: "sh",
    subcommand: "-c",
    exitCode: 3,
    stderr: "broken\n",
  });
});

test("run reports a non-zero exit as a value without failing", async () => {
  expect((await spawning(run("sh", ["-c", "exit 2"]))).code).toBe(2);
});

test("a command ended by a signal exits with status 1", async () => {
  expect((await spawning(run("sh", ["-c", "kill -TERM $$"]))).code).toBe(1);
});

test("a command reads its input and prints captured stdout", async () => {
  const result = await spawning(runChecked("cat", [], { input: "héllo\n", capture: true }));

  expect(result.stdout).toBe("héllo\n");
});

test("extra environment variables are added to the inherited ones", async () => {
  const result = await spawning(
    run("sh", ["-c", 'echo "$HUIA_TEST:${PATH:+inherited}"'], {
      env: { HUIA_TEST: "set" },
      capture: true,
    }),
  );

  expect(result.stdout).toBe("set:inherited\n");
});

test("a command shares the terminal: inherited stdin and stdout, in this process group", async () => {
  const { layer, spawned } = recordCommands();

  await Effect.runPromise(Effect.provide(run("docker", ["compose", "logs"]), layer));

  expect(spawned[0]?.options).toMatchObject({
    stdin: "inherit",
    stdout: "inherit",
    detached: false,
  });
});

test("interrupting a command stops its process", async () => {
  const file = `${await tempDirectory("huia-run-")}/pid`;

  const pid = await spawning(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        run("sh", ["-c", 'echo $$ >"$1.new"; mv "$1.new" "$1"; exec sleep 60', "sh", file]),
      );

      while (!(yield* Effect.promise(() => fileExists(file)))) yield* Effect.sleep("10 millis");

      yield* Fiber.interrupt(fiber);

      return Number(yield* Effect.promise(() => readFile(file)));
    }),
  );

  expect(pid).toBeGreaterThan(0);
  expect(() => process.kill(pid, 0)).toThrow("ESRCH");
});

test("an invalid command name is a defect and still rejects", async () => {
  await expect(spawning(run("bad\0command", []))).rejects.toThrow("NUL character");
});

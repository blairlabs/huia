import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { afterEach, expect, test } from "vite-plus/test";
import { CommandSpawnError, runCommand, runInForeground } from "./runCommand.ts";

function run(...args: Parameters<typeof runCommand>) {
  return Effect.runPromise(runCommand(...args).pipe(Effect.provide(NodeServices.layer)));
}

function runFailure(...args: Parameters<typeof runCommand>) {
  return Effect.runPromise(
    Effect.flip(runCommand(...args)).pipe(Effect.provide(NodeServices.layer)),
  );
}

test("a command that exits non-zero comes back as a result with its code and output", async () => {
  const result = await run(process.execPath, [
    "-e",
    "console.log('out'); console.error('err'); process.exit(3)",
  ]);

  expect(result).toEqual({ code: 3, stdout: "out\n", stderr: "err\n" });
});

test("a command ended by a signal has no exit code", async () => {
  expect(await run("/bin/sh", ["-c", "echo out; kill -TERM $$"])).toEqual({
    code: null,
    stdout: "out\n",
    stderr: "",
  });
});

test("input reaches the command and stderr is streamed as it arrives", async () => {
  const chunks: string[] = [];

  const result = await run("/bin/sh", ["-c", "cat; echo err >&2"], {
    input: "héllo",
    onStderr: (chunk) => chunks.push(chunk),
  });

  expect(result).toEqual({ code: 0, stdout: "héllo", stderr: "err\n" });
  expect(chunks.join("")).toBe("err\n");
});

test("env replaces the inherited environment", async () => {
  const result = await run("/bin/sh", ["-c", 'echo "$HUIA_TEST:$HOME"'], {
    env: { HUIA_TEST: "set" },
  });

  expect(result.stdout).toBe("set:\n");
});

test("a command stays in this process's group, so Ctrl-C reaches it", async () => {
  const own = await run("/bin/sh", ["-c", `ps -o pgid= -p ${process.pid}`]);
  const child = await run("/bin/sh", ["-c", "ps -o pgid= -p $$"]);

  expect(child.stdout.trim()).toMatch(/^\d+$/);
  expect(child.stdout.trim()).toBe(own.stdout.trim());
});

test("interrupting a command stops its process", async () => {
  let pid = 0;

  await Effect.runPromise(
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();

      const command = yield* Effect.forkChild(
        runCommand("/bin/sh", ["-c", "echo $$ >&2; exec sleep 60"], {
          onStderr: (chunk) => {
            pid = Number(chunk);
            Deferred.doneUnsafe(started, Effect.void);
          },
        }),
      );

      yield* Deferred.await(started);
      yield* Fiber.interrupt(command);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  expect(pid).toBeGreaterThan(0);
  expect(() => process.kill(pid, 0)).toThrow("ESRCH");
});

test("a missing executable is reported as such", async () => {
  const failure = await runFailure("huia-no-such-command", []);

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure).toMatchObject({
    reason: "MissingExecutable",
    command: "huia-no-such-command",
    errorCode: "ENOENT",
  });
});

test("a missing working directory is reported as such, not as a missing executable", async () => {
  const cwd = path.join(mkdtempSync(path.join(tmpdir(), "run-command-")), "missing");

  const failure = await runFailure(process.execPath, [], { cwd });

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure).toMatchObject({ reason: "MissingWorkingDirectory", errorCode: "ENOENT" });
  expect(failure.message).toContain(cwd);
});

test("an executable that cannot be started keeps its error code and cause", async () => {
  const notExecutable = path.join(mkdtempSync(path.join(tmpdir(), "run-command-")), "tool");
  writeFileSync(notExecutable, "#!/bin/sh\n");
  chmodSync(notExecutable, 0o644);

  const failure = await runFailure(notExecutable, []);

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure).toMatchObject({
    reason: "SpawnFailed",
    command: notExecutable,
    errorCode: "EACCES",
  });
  expect(failure.cause).toBeInstanceOf(Error);
});

test("arguments that Node rejects are a defect, not a spawn failure", async () => {
  await expect(run(process.execPath, [], { cwd: "bad\0cwd" })).rejects.toThrow("null bytes");
});

const inNode = <A, E>(program: Effect.Effect<A, E, NodeServices.NodeServices>) =>
  Effect.runPromise(Effect.provide(program, NodeServices.layer));

const local = (file: string) => JSON.stringify(path.join(import.meta.dirname, file));

const recordedExitCode = process.exitCode;

afterEach(() => {
  process.exitCode = recordedExitCode;
});

test.each([
  ["the child's exit code", "exit 3", 3],
  ["1 when a signal ended the child", "kill -KILL $$", 1],
])("runInForeground records %s", async (_name, script, expected) => {
  await inNode(runInForeground("sh", ["-c", script], {}));

  expect(process.exitCode).toBe(expected);
});

test("runInForeground forwards each signal as itself and exits with the child's code", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "foreground-"));
  const child = path.join(directory, "child.mjs");
  const script = path.join(directory, "script.ts");

  writeFileSync(
    child,
    `process.on("SIGINT", () => console.log("child got SIGINT"));
process.on("SIGHUP", () => console.log("child got SIGHUP"));
process.on("SIGTERM", () => process.exit(7));
setTimeout(() => {}, 10_000);
console.log("child up");
`,
  );
  writeFileSync(
    script,
    `import { Effect } from ${JSON.stringify(import.meta.resolve("effect"))};
import { exitWith, exitWithRecordedCode, runScript } from ${local("cli.ts")};
import { runInForeground } from ${local("runCommand.ts")};

runScript(
  runInForeground(process.execPath, [${JSON.stringify(child)}], {}).pipe(
    Effect.catchTag("CommandSpawnError", exitWith(1)),
  ),
  { teardown: exitWithRecordedCode },
);
`,
  );

  const parent = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });

  parent.stdout.on("data", (chunk: Buffer) => {
    if (chunk.includes("child up")) parent.kill("SIGINT");
    else if (chunk.includes("child got SIGINT")) parent.kill("SIGHUP");
    else if (chunk.includes("child got SIGHUP")) parent.kill("SIGTERM");
  });

  const code = await new Promise<number | null>((resolve) => {
    parent.on("close", (exitCode) => resolve(exitCode));
  });

  expect(code).toBe(7);
});

test("a signal that arrives while the foreground child is starting still reaches it", async () => {
  const spawner = ChildProcessSpawner.ChildProcessSpawner;

  const signalledWhileStarting = Layer.effect(
    spawner,
    Effect.map(spawner, (real) =>
      ChildProcessSpawner.make((command) =>
        Effect.gen(function* () {
          process.kill(process.pid, "SIGTERM");
          yield* Effect.sleep("50 millis");

          return yield* real.spawn(command);
        }),
      ),
    ),
  );

  await inNode(runInForeground("sleep", ["10"], {}).pipe(Effect.provide(signalledWhileStarting)));

  expect(process.exitCode).toBe(1);
}, 5000);

test("runInForeground reports a missing executable", async () => {
  const failure = await inNode(Effect.flip(runInForeground("/nope/missing", [], {})));

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure.reason).toBe("MissingExecutable");
});

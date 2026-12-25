import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { layer } from "@effect/vitest";
import { Cause, Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { afterEach, expect, test } from "vite-plus/test";
import { CommandSpawnError, runCommand, runInForeground } from "./runCommand.ts";

const local = (file: string) => JSON.stringify(path.join(import.meta.dirname, file));

const recordedExitCode = process.exitCode;

afterEach(() => {
  process.exitCode = recordedExitCode;
});

layer(NodeServices.layer, { excludeTestServices: true })((it) => {
  it.effect("a command that exits non-zero comes back as a result with its code and output", () =>
    Effect.gen(function* () {
      const result = yield* runCommand(process.execPath, [
        "-e",
        "console.log('out'); console.error('err'); process.exit(3)",
      ]);

      expect(result).toEqual({ code: 3, stdout: "out\n", stderr: "err\n" });
    }),
  );

  it.effect("a command ended by a signal has no exit code", () =>
    Effect.gen(function* () {
      expect(yield* runCommand("/bin/sh", ["-c", "echo out; kill -TERM $$"])).toEqual({
        code: null,
        stdout: "out\n",
        stderr: "",
      });
    }),
  );

  it.effect("input reaches the command and stderr is streamed as it arrives", () =>
    Effect.gen(function* () {
      const chunks: string[] = [];

      const result = yield* runCommand("/bin/sh", ["-c", "cat; echo err >&2"], {
        input: "héllo",
        onStderr: (chunk) => chunks.push(chunk),
      });

      expect(result).toEqual({ code: 0, stdout: "héllo", stderr: "err\n" });
      expect(chunks.join("")).toBe("err\n");
    }),
  );

  it.effect("env replaces the inherited environment", () =>
    Effect.gen(function* () {
      const result = yield* runCommand("/bin/sh", ["-c", 'echo "$HUIA_TEST:$HOME"'], {
        env: { HUIA_TEST: "set" },
      });

      expect(result.stdout).toBe("set:\n");
    }),
  );

  it.effect("a command stays in this process's group, so Ctrl-C reaches it", () =>
    Effect.gen(function* () {
      const own = yield* runCommand("/bin/sh", ["-c", `ps -o pgid= -p ${process.pid}`]);
      const child = yield* runCommand("/bin/sh", ["-c", "ps -o pgid= -p $$"]);

      expect(child.stdout.trim()).toMatch(/^\d+$/);
      expect(child.stdout.trim()).toBe(own.stdout.trim());
    }),
  );

  it.effect("interrupting a command stops its process", () =>
    Effect.gen(function* () {
      let pid = 0;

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

      expect(pid).toBeGreaterThan(0);
      expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    }),
  );

  it.effect("a missing executable is reported as such", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(runCommand("huia-no-such-command", []));

      expect(failure).toBeInstanceOf(CommandSpawnError);
      expect(failure).toMatchObject({
        reason: "MissingExecutable",
        command: "huia-no-such-command",
        errorCode: "ENOENT",
      });
    }),
  );

  it.effect("a missing working directory is reported as such, not as a missing executable", () =>
    Effect.gen(function* () {
      const cwd = path.join(mkdtempSync(path.join(tmpdir(), "run-command-")), "missing");

      const failure = yield* Effect.flip(runCommand(process.execPath, [], { cwd }));

      expect(failure).toBeInstanceOf(CommandSpawnError);
      expect(failure).toMatchObject({ reason: "MissingWorkingDirectory", errorCode: "ENOENT" });
      expect(failure.message).toContain(cwd);
    }),
  );

  it.effect("an executable that cannot be started keeps its error code and cause", () =>
    Effect.gen(function* () {
      const notExecutable = path.join(mkdtempSync(path.join(tmpdir(), "run-command-")), "tool");
      writeFileSync(notExecutable, "#!/bin/sh\n");
      chmodSync(notExecutable, 0o644);

      const failure = yield* Effect.flip(runCommand(notExecutable, []));

      expect(failure).toBeInstanceOf(CommandSpawnError);
      expect(failure).toMatchObject({
        reason: "SpawnFailed",
        command: notExecutable,
        errorCode: "EACCES",
      });
      expect(failure.cause).toBeInstanceOf(Error);
    }),
  );

  it.effect("arguments that Node rejects are a defect, not a spawn failure", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(runCommand(process.execPath, [], { cwd: "bad\0cwd" }));

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
        message: expect.stringContaining("null bytes"),
      });
    }),
  );

  it.effect.each([
    ["the child's exit code", "exit 3", 3],
    ["1 when a signal ended the child", "kill -KILL $$", 1],
  ] as const)("runInForeground records %s", ([_name, script, expected]) =>
    Effect.gen(function* () {
      yield* runInForeground("sh", ["-c", script], {});

      expect(process.exitCode).toBe(expected);
    }),
  );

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

  it.effect(
    "a signal that arrives while the foreground child is starting still reaches it",
    () =>
      Effect.gen(function* () {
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

        yield* runInForeground("sleep", ["10"], {}).pipe(Effect.provide(signalledWhileStarting));

        expect(process.exitCode).toBe(1);
      }),
    5000,
  );

  it.effect("runInForeground reports a missing executable", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(runInForeground("/nope/missing", [], {}));

      expect(failure).toBeInstanceOf(CommandSpawnError);
      expect(failure.reason).toBe("MissingExecutable");
    }),
  );
});

import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { runCommand, CommandSpawnError } from "./runCommand.ts";

test("a command that exits non-zero comes back as a result with its code and output", async () => {
  const result = await runCommand(process.execPath, [
    "-e",
    "console.log('out'); console.error('err'); process.exit(3)",
  ]);

  expect(result).toEqual(Result.succeed({ code: 3, stdout: "out\n", stderr: "err\n" }));
});

test("a missing executable is reported as such", async () => {
  const failure = Result.getOrThrow(Result.flip(await runCommand("huia-no-such-command", [])));

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure).toMatchObject({
    reason: "MissingExecutable",
    command: "huia-no-such-command",
    errorCode: "ENOENT",
  });
});

test("a missing working directory is reported as such, not as a missing executable", async () => {
  const cwd = path.join(mkdtempSync(path.join(tmpdir(), "run-command-")), "missing");

  const failure = Result.getOrThrow(Result.flip(await runCommand(process.execPath, [], { cwd })));

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure).toMatchObject({ reason: "MissingWorkingDirectory", errorCode: "ENOENT" });
  expect(failure.message).toContain(cwd);
});

test("an executable that cannot be started keeps its error code and cause", async () => {
  const notExecutable = path.join(mkdtempSync(path.join(tmpdir(), "run-command-")), "tool");
  writeFileSync(notExecutable, "#!/bin/sh\n");
  chmodSync(notExecutable, 0o644);

  const failure = Result.getOrThrow(Result.flip(await runCommand(notExecutable, [])));

  expect(failure).toBeInstanceOf(CommandSpawnError);
  expect(failure).toMatchObject({
    reason: "SpawnFailed",
    command: notExecutable,
    errorCode: "EACCES",
  });
  expect(failure.cause).toBeInstanceOf(Error);
});

test("arguments that Node rejects are a defect, not a spawn failure", async () => {
  await expect(runCommand(process.execPath, [], { cwd: "bad\0cwd" })).rejects.toMatchObject({
    code: "ERR_INVALID_ARG_VALUE",
  });
});

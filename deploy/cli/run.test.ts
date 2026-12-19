import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { CommandFailedError, CommandSpawnError } from "./errors.ts";
import { run, runChecked } from "./run.ts";

test("a command that is not installed comes back as a classified spawn failure", async () => {
  const result = await run("huia-no-such-command", []);

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CommandSpawnError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "NotFound",
    command: "huia-no-such-command",
  });
});

test("a command that exits non-zero keeps its exit code and stderr in the failure", async () => {
  const result = await runChecked("sh", ["-c", "echo broken >&2; exit 3"]);

  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(CommandFailedError);
  expect(Result.isFailure(result) && result.failure).toMatchObject({
    command: "sh",
    subcommand: "-c",
    exitCode: 3,
    stderr: "broken\n",
  });
});

test("run reports a non-zero exit as a value without failing", async () => {
  const result = await run("sh", ["-c", "exit 2"]);

  expect(Result.getOrThrow(result).code).toBe(2);
});

test("captured stdout comes back from a successful command", async () => {
  const result = await runChecked("sh", ["-c", "echo hello"], { capture: true });

  expect(Result.getOrThrow(result).stdout).toBe("hello\n");
});

test("an invalid command name is a defect and still rejects", async () => {
  await expect(run("bad\0command", [])).rejects.toThrow("null bytes");
});

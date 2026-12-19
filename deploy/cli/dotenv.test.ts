import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { formatDotenvValue, parseDotenv, readDotenv, updateDotenv } from "./dotenv.ts";

test("a value written to .env reads back unchanged", () => {
  const values = ["prod:happy-otter-123|eyJ2MiI6ImFiYyJ9", "Example Club <events@example.org>", ""];

  for (const value of values) {
    const formatted = Result.getOrThrow(formatDotenvValue(value));

    expect(parseDotenv(`NAME=${formatted}\n`).get("NAME")).toBe(value);
  }
});

test("a value that would break the .env file comes back as a classified failure", () => {
  const result = formatDotenvValue("line one\nline two");

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "ContainsNewline",
  });
});

test("a secret that cannot be saved is never printed in the error", () => {
  const secret = `it's-$ecret"`;
  const result = formatDotenvValue(secret);

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    reason: "UnquotableValue",
  });
  expect(Result.isFailure(result) && result.failure.message).not.toContain(secret);
});

test("a missing .env file reads as empty", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-dotenv-"));

  expect(Result.getOrThrow(readDotenv(path.join(directory, ".env"))).size).toBe(0);
});

test("a .env file under something that is not a directory reports the file and why", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-dotenv-"));
  const blocker = path.join(directory, "blocker");
  writeFileSync(blocker, "");

  const result = updateDotenv(path.join(blocker, "nested", ".env"), { NAME: "value" });

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "readFile",
    reason: "Failed",
    file: path.join(blocker, "nested", ".env"),
  });
});

test("a value that cannot be saved leaves the existing .env file untouched", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "huia-dotenv-"));
  const file = path.join(directory, ".env");

  Result.getOrThrow(updateDotenv(file, { KEPT: "yes" }));

  const result = updateDotenv(file, { BROKEN: "a\nb" });

  expect(Result.isFailure(result) && result.failure._tag).toBe("DotenvValueError");
  expect(Result.getOrThrow(readDotenv(file)).get("KEPT")).toBe("yes");
  expect(Result.getOrThrow(readDotenv(file)).has("BROKEN")).toBe(false);
});

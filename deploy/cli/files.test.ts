import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { copyTextFile, readTextFile, removeDirectory, writeTextFile } from "./files.ts";

const directory = () => mkdtempSync(path.join(tmpdir(), "huia-files-"));

test("a file that does not exist reads as undefined rather than a failure", () => {
  expect(Result.getOrThrow(readTextFile(path.join(directory(), "missing")))).toBeUndefined();
});

test("text written to a file reads back unchanged", () => {
  const file = path.join(directory(), "note");

  Result.getOrThrow(writeTextFile(file, "hello\n", 0o600));

  expect(Result.getOrThrow(readTextFile(file))).toBe("hello\n");
});

test("reading a directory as a file reports the path and a classified reason", () => {
  const folder = directory();
  const result = readTextFile(folder);

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "readFile",
    reason: "Failed",
    file: folder,
  });
});

test("writing into a missing directory reports that it does not exist", () => {
  const file = path.join(directory(), "missing", "note");
  const result = writeTextFile(file, "text", 0o600);

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "writeFile",
    reason: "NotFound",
    file,
  });
});

test("an invalid path is a defect and still throws", () => {
  expect(() => readTextFile("bad\0path")).toThrow("null bytes");
});

test("copying a file that does not exist names the source", () => {
  const from = path.join(directory(), "missing");
  const result = copyTextFile(from, path.join(directory(), "copy"));

  expect(Result.isFailure(result) && result.failure).toMatchObject({
    operation: "copyFile",
    reason: "NotFound",
    file: from,
  });
});

test("a copied file reads back unchanged", () => {
  const source = path.join(directory(), "source");
  const target = path.join(directory(), "target");
  Result.getOrThrow(writeTextFile(source, "template\n", 0o600));

  Result.getOrThrow(copyTextFile(source, target));

  expect(Result.getOrThrow(readTextFile(target))).toBe("template\n");
});

test("removing a directory that does not exist is not a failure", () => {
  expect(Result.isSuccess(removeDirectory(path.join(directory(), "missing")))).toBe(true);
});

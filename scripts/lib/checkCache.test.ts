import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { CheckCacheError, readCache } from "./checkCache.ts";

function cacheFile(content?: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "check-cache-")), "check-changed.json");

  if (content !== undefined) writeFileSync(file, content);

  return file;
}

test("a missing cache means nothing passed before", () => {
  expect(readCache(cacheFile())).toEqual(Result.succeed(undefined));
});

test("a cache entry is read back", () => {
  const entry = { key: "abc", summary: ["pass  lint"] };

  expect(readCache(cacheFile(JSON.stringify(entry)))).toEqual(Result.succeed(entry));
});

test.each(["{not json", JSON.stringify({ key: 1 }), "[]"])(
  "cache content that is not an entry (%s) is ignored so the next pass rewrites it",
  (content) => {
    expect(readCache(cacheFile(content))).toEqual(Result.succeed(undefined));
  },
);

test("a cache that exists but cannot be read is reported instead of treated as missing", () => {
  const file = cacheFile();
  mkdirSync(file);

  const failure = Result.getOrThrow(Result.flip(readCache(file)));

  expect(failure).toBeInstanceOf(CheckCacheError);
  expect(failure).toMatchObject({
    operation: "readCache",
    reason: "ReadFailed",
    path: file,
    errorCode: "EISDIR",
  });
});

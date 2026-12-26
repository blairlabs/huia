import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { CheckCacheError, readCache } from "./checkCache.ts";

function cacheFile(content?: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "check-cache-")), "check-changed.json");

  if (content !== undefined) writeFileSync(file, content);

  return file;
}

it.effect("a missing cache means nothing passed before", () =>
  Effect.gen(function* () {
    expect(yield* readCache(cacheFile())).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { key: "abc", passed: true, output: ["  pass  lint"] },
  { key: "abc", passed: false, output: ["[lint] error", "  FAIL  lint"] },
])("a cache entry is read back (passed: $passed)", (entry) =>
  Effect.gen(function* () {
    expect(yield* readCache(cacheFile(JSON.stringify(entry)))).toEqual(entry);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  "{not json",
  JSON.stringify({ key: 1 }),
  "[]",
  JSON.stringify({ key: "abc", summary: ["  pass  lint"] }),
  JSON.stringify({ key: "abc", passed: false, output: [1] }),
])("cache content that is not an entry (%s) is ignored so the next pass rewrites it", (content) =>
  Effect.gen(function* () {
    expect(yield* readCache(cacheFile(content))).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("a cache that exists but cannot be read is reported instead of treated as missing", () =>
  Effect.gen(function* () {
    const file = cacheFile();
    mkdirSync(file);

    const failure = yield* Effect.flip(readCache(file));

    expect(failure).toBeInstanceOf(CheckCacheError);
    expect(failure).toMatchObject({
      operation: "readCache",
      reason: "ReadFailed",
      path: file,
      errorCode: "EISDIR",
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

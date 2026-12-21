import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";
import { CheckCacheError, readCache } from "./checkCache.ts";

function run<A, E>(program: Effect.Effect<A, E, NodeServices.NodeServices>): Promise<A> {
  return Effect.runPromise(Effect.provide(program, NodeServices.layer));
}

function cacheFile(content?: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "check-cache-")), "check-changed.json");

  if (content !== undefined) writeFileSync(file, content);

  return file;
}

test("a missing cache means nothing passed before", async () => {
  expect(await run(readCache(cacheFile()))).toBeUndefined();
});

test("a cache entry is read back", async () => {
  const entry = { key: "abc", summary: ["pass  lint"] };

  expect(await run(readCache(cacheFile(JSON.stringify(entry))))).toEqual(entry);
});

test.each(["{not json", JSON.stringify({ key: 1 }), "[]"])(
  "cache content that is not an entry (%s) is ignored so the next pass rewrites it",
  async (content) => {
    expect(await run(readCache(cacheFile(content)))).toBeUndefined();
  },
);

test("a cache that exists but cannot be read is reported instead of treated as missing", async () => {
  const file = cacheFile();
  mkdirSync(file);

  const failure = await run(Effect.flip(readCache(file)));

  expect(failure).toBeInstanceOf(CheckCacheError);
  expect(failure).toMatchObject({
    operation: "readCache",
    reason: "ReadFailed",
    path: file,
    errorCode: "EISDIR",
  });
});

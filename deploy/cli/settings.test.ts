import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BunFileSystem } from "@effect/platform-bun";
import { Effect, Layer, Path } from "effect";
import type { FileSystem } from "effect";
import { expect, test, vi } from "vite-plus/test";

const root = mkdtempSync(path.join(tmpdir(), "huia-settings-"));

vi.stubEnv("HUIA_ROOT", root);

const { readSetting, requireSetting, siteMode, updateServiceEnv, updateSettings } =
  await import("./settings.ts");

function runFiles<A, E>(program: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) {
  return Effect.runPromise(Effect.provide(program, Layer.merge(BunFileSystem.layer, Path.layer)));
}

test("a saved setting reads back, and one that is not saved is undefined", async () => {
  await runFiles(updateSettings({ CONVEX_PROJECT: "team:huia" }));

  expect(await runFiles(readSetting("CONVEX_PROJECT"))).toBe("team:huia");
  expect(await runFiles(readSetting("CONVEX_URL"))).toBeUndefined();
});

test("a required setting that is empty is reported as missing with its file", async () => {
  writeFileSync(path.join(root, ".env"), "CONVEX_URL=\n");

  expect(await runFiles(Effect.flip(requireSetting("CONVEX_URL")))).toMatchObject({
    operation: "requireSetting",
    name: "CONVEX_URL",
    file: path.join(root, ".env"),
  });
});

test("only a known site mode is accepted", async () => {
  await runFiles(updateSettings({ HUIA_SITE: "caddy" }));

  expect(await runFiles(siteMode())).toBe("caddy");

  await runFiles(updateSettings({ HUIA_SITE: "nginx" }));

  expect(await runFiles(Effect.flip(siteMode()))).toMatchObject({
    operation: "siteMode",
    value: "nginx",
  });
});

test("a service's settings go to its own .env file", async () => {
  await runFiles(updateServiceEnv("caddy", { HUIA_DOMAIN: "events.example.org" }));

  expect(readFileSync(path.join(root, "caddy", ".env"), "utf8")).toBe(
    "HUIA_DOMAIN=events.example.org\n",
  );
});

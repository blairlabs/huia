import path from "node:path";
import { Effect } from "effect";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import {
  emptyDirectory,
  readFile,
  runFiles,
  tempDirectory,
  writeFile,
} from "./files-test-helper.ts";

const root = await tempDirectory("huia-settings-");

vi.stubEnv("HUIA_ROOT", root);

const { readSetting, requireSetting, siteMode, updateServiceEnv, updateSettings } =
  await import("./settings.ts");

beforeEach(async () => {
  await emptyDirectory(root);
});

test("a saved setting reads back, and one that is not saved is undefined", async () => {
  await runFiles(updateSettings({ CONVEX_PROJECT: "team:huia" }));

  expect(await runFiles(readSetting("CONVEX_PROJECT"))).toBe("team:huia");
  expect(await runFiles(readSetting("CONVEX_URL"))).toBeUndefined();
});

test("a required setting that is empty is reported as missing with its file", async () => {
  await writeFile(path.join(root, ".env"), "CONVEX_URL=\n");

  expect(await runFiles(Effect.flip(requireSetting("CONVEX_URL")))).toMatchObject({
    operation: "requireSetting",
    setting: "CONVEX_URL",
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

  expect(await readFile(path.join(root, "caddy", ".env"))).toBe("HUIA_DOMAIN=events.example.org\n");
});

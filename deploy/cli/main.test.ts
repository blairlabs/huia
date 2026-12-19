import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vite-plus/test";

const MAIN = path.join(import.meta.dirname, "main.ts");

function huia(...args: string[]) {
  return spawnSync(process.execPath, [MAIN, ...args], {
    encoding: "utf8",
    env: { ...process.env, HUIA_ROOT: mkdtempSync(path.join(tmpdir(), "huia-main-")) },
    input: "",
  });
}

test("an unknown setup step prints the usage and exits with status 1", () => {
  const result = huia("setup", "bogus");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Unknown step bogus.");
  expect(result.stderr).toContain("Usage: huia <command>");
});

test("a step that needs a missing setting names it and exits with status 1", () => {
  const result = huia("setup", "admin");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("CONVEX_URL is missing from");
  expect(result.stderr).toContain("Run huia setup.");
});

test("an unknown command prints the usage and exits with status 1", () => {
  const result = huia("bogus");

  expect(result.status).toBe(1);
  expect(result.stdout).toContain("Usage: huia <command>");
});

test("input that ends during a prompt prints the message and exits with status 1", () => {
  const result = huia("setup", "site");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(
    "\nInput ended before setup finished. Run the command again to continue.",
  );
});

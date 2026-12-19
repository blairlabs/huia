import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { assertInfisicalReady, readInfisicalFolder, InfisicalSetupError } from "./infisical.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

function withInfisical(script: string): void {
  const bin = mkdtempSync(path.join(tmpdir(), "infisical-bin-"));
  writeFileSync(path.join(bin, "infisical"), `#!/bin/sh\n${script}\n`);
  chmodSync(path.join(bin, "infisical"), 0o755);
  vi.stubEnv("PATH", bin);
}

test("a missing Infisical CLI is reported with install guidance", async () => {
  vi.stubEnv("PATH", mkdtempSync(path.join(tmpdir(), "empty-bin-")));

  const failure = Result.getOrThrow(Result.flip(await assertInfisicalReady()));

  expect(failure).toBeInstanceOf(InfisicalSetupError);
  expect(failure).toMatchObject({
    operation: "assertInfisicalReady",
    reason: "CliMissing",
  });
  expect(failure.message).toContain("nix develop");
});

test("exported secrets keep only string key and value pairs", async () => {
  withInfisical(`echo '[{"key":"A","value":"1"},{"key":"B","value":2},{"key":"C"}]'`);

  expect(await readInfisicalFolder("/web")).toEqual(Result.succeed({ A: "1" }));
});

test("an export that exits non-zero names the folder and the last stderr line", async () => {
  withInfisical(`echo 'first' >&2; echo 'not logged in' >&2; exit 1`);

  const failure = Result.getOrThrow(Result.flip(await readInfisicalFolder("/web")));

  expect(failure).toBeInstanceOf(InfisicalSetupError);
  expect(failure).toMatchObject({
    operation: "readInfisicalFolder",
    reason: "ExportFailed",
    folder: "/web",
  });
  expect(failure.message).toContain("not logged in");
  expect(failure.message).not.toContain("first");
});

test.each([
  ["a JSON object", `{"key":"A","value":"1"}`],
  ["text that is not JSON", "welcome"],
])("an export that is %s is reported instead of treated as empty", async (_name, output) => {
  withInfisical(`echo '${output}'`);

  const failure = Result.getOrThrow(Result.flip(await readInfisicalFolder("/convex")));

  expect(failure).toBeInstanceOf(InfisicalSetupError);
  expect(failure).toMatchObject({
    reason: "InvalidExport",
    folder: "/convex",
  });
});

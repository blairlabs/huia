import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test } from "vite-plus/test";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
});

function checkLicenses(args: readonly string[], pnpm: string) {
  const bin = mkdtempSync(path.join(tmpdir(), "check-licenses-"));
  directories.push(bin);
  writeFileSync(path.join(bin, "pnpm"), `#!/bin/sh\n${pnpm}\n`);
  chmodSync(path.join(bin, "pnpm"), 0o755);

  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, "check-licenses.ts"), ...args],
    { encoding: "utf8", env: { ...process.env, PATH: `${bin}:/usr/bin:/bin` } },
  );

  return { status, stdout, stderr };
}

test("permitted licences pass for the project given as an argument", () => {
  const result = checkLicenses(
    ["scripts"],
    `case "$PWD" in */scripts) echo '{"MIT":[{"name":"a","versions":["1.0.0"]}]}' ;; esac`,
  );

  expect(result).toEqual({
    status: 0,
    stdout: "Production dependencies in scripts carry no denied licences.\n",
    stderr: "",
  });
});

test("denied licences are listed and exit with status 1", () => {
  const result = checkLicenses(
    [],
    `echo '{"SSPL-1.0":[{"name":"b","versions":["1.0.0","2.0.0"]}]}'`,
  );

  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe(
    "Production dependencies in . carry denied licences:\n" +
      "- SSPL-1.0: b@1.0.0, b@2.0.0\n" +
      "Replace the package, or change DENIED_LICENSE in scripts/lib/licenses.ts if its terms are acceptable.\n",
  );
});

test.each([
  ["pnpm exits non-zero", ["."], "echo 'no lockfile' >&2; exit 3", "no lockfile"],
  ["pnpm prints something other than JSON", ["."], "echo welcome", "is not valid JSON"],
  ["the project does not exist", ["nope"], "exit 0", "nope does not exist"],
])("a check where %s names the project and exits with status 1", (_name, args, pnpm, reason) => {
  const result = checkLicenses(args, pnpm);

  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(new RegExp(`^pnpm licenses failed in ${args[0]}:\n`));
  expect(result.stderr).toContain(reason);
  expect(result.stderr).not.toContain("    at ");
});

test("an unknown option prints the usage and exits with status 1 without running pnpm", () => {
  const result = checkLicenses(["--bogus"], "echo ran >&2");

  expect(result.status).toBe(1);
  expect(result.stdout).toContain("check-licenses [flags] [<project>]");
  expect(result.stderr).toContain("--bogus");
  expect(result.stderr).not.toContain("ran");
});

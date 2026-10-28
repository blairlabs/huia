/// <reference types="node" />
// `pnpm check:changed`: the fast checks CI would run, scoped to the files this
// branch changed since the merge base with origin/main (or the given ref);
// untracked files count. An identical rerun prints the last passing summary.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const REF = process.argv[2] ?? "origin/main";
const CODE = /\.[cm]?[jt]sx?$/u;
const FORMATTABLE = /\.[cm]?[jt]sx?$|\.jsonc?$|\.css$|\.md$|\.html$|\.ya?ml$/u;
const DOCS = /(?:^|\/)(?:docs|\.agents)\/|\.md$/u;

const CONTEXT =
  /^(?:AGENTS\.md|CLAUDE\.md|CONTEXT\.md)$|^\.agents\/skills\/[^/]+\/SKILL\.md$|^tools\/agent-context\//u;

// Settings and dependency locks change what every file compiles, lints or tests as.
const CONFIG =
  /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig\.json|convex\/tsconfig\.json|\.oxlintrc\.json|\.oxfmtrc\.json|\.fallowrc\.json)$/u;

const FORMAT_IGNORED =
  /^\.agents\/|^\.claude\/|^tools\/oxlint\/anti-slop\/|_generated\/|^src\/routeTree\.gen\.ts$/u;

const CACHE = path.join(ROOT, "node_modules/.cache/check-changed.json");
const MAX_BUFFER = 256 * 1024 * 1024;

type Step = { name: string; args: ReadonlyArray<string> };

type Result = { name: string; ok: boolean; seconds: string };

type CacheEntry = { key: string; summary: ReadonlyArray<string> };

// quotePath=false keeps non-ASCII paths as real paths instead of quoted escapes.
function git(...args: ReadonlyArray<string>): string[] {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
  })
    .split("\n")
    .filter((line) => line !== "");
}

function isCacheEntry(value: unknown): value is CacheEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "key" in value &&
    typeof value.key === "string" &&
    "summary" in value &&
    Array.isArray(value.summary)
  );
}

// A missing or unreadable cache is a miss, never a failure.
function readCache(): CacheEntry | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(CACHE, "utf8"));

    return isCacheEntry(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** One hash over the diff and the files on disk, so a summary matches this tree. */
function inputKey(base: string, files: ReadonlyArray<string>): string {
  const diff = execFileSync(
    "git",
    ["diff", "--binary", "--no-renames", "--no-ext-diff", "--no-textconv", base, "--"],
    { cwd: ROOT, maxBuffer: MAX_BUFFER },
  );

  // A rebase onto a newer main keeps the branch diff but changes what it sits on,
  // so the baseline and the Node version are part of the key.
  const hash = createHash("sha256").update(`${base}\0${process.version}\0`).update(diff);

  for (const file of files) {
    hash.update(`\0${file}\0`);
    // An untracked file is not in the diff, and editing it must still miss the cache.
    const absolute = path.join(ROOT, file);

    if (statSync(absolute, { throwIfNoEntry: false })?.isFile())
      hash.update(readFileSync(absolute));
  }

  return hash.digest("hex");
}

function writeCache(key: string, summary: ReadonlyArray<string>): void {
  const temp = `${CACHE}.${process.pid}`;

  try {
    // Write then rename, so a concurrent run never reads half a file.
    mkdirSync(path.dirname(CACHE), { recursive: true });
    writeFileSync(temp, JSON.stringify({ key, summary }));
    renameSync(temp, CACHE);
  } catch (error) {
    console.warn(`  pass not cached: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function runStep(step: Step): Promise<Result> {
  return new Promise((resolve) => {
    const started = performance.now();
    let pending = "";
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;

      if (pending !== "") console.log(`[${step.name}] ${pending}`);
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(`> ${step.name}  ${ok ? "pass" : "FAIL"}  ${seconds}s`);
      resolve({ name: step.name, ok, seconds });
    };

    const write = (chunk: Buffer) => {
      pending += chunk.toString();
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";

      for (const line of lines) console.log(`[${step.name}] ${line}`);
    };

    const child = spawn("pnpm", ["--silent", "exec", ...step.args], { cwd: ROOT });

    child.stdout.on("data", write);
    child.stderr.on("data", write);
    child.on("error", (error) => {
      console.log(`[${step.name}] ${error.message}`);
      finish(false);
    });
    child.on("close", (code) => finish(code === 0));
  });
}

async function main(): Promise<void> {
  const mergeBase = spawnSync("git", ["merge-base", "HEAD", REF], { cwd: ROOT, encoding: "utf8" });

  if (mergeBase.status !== 0) {
    console.error(
      `check:changed: no merge base with ${REF}. Run \`git fetch origin\`, or pass a ref: pnpm check:changed <ref>.`,
    );
    process.exit(1);
  }

  const base = mergeBase.stdout.trim();
  const shortBase = base.slice(0, 12);
  const untracked = git("ls-files", "--others", "--exclude-standard");
  const changed = git("diff", "--name-only", "--no-renames", base, "--");
  const files = [...new Set([...changed, ...untracked])].toSorted();

  if (files.length === 0) {
    console.log(`check:changed: no changes since ${shortBase}.`);
    process.exit(0);
  }

  const cache = readCache();
  const key = inputKey(base, files);

  if (cache?.key === key) {
    console.log("Nothing changed since the last passing run.\n");
    console.log(cache.summary.join("\n"));
    process.exit(0);
  }

  console.log(`check:changed: ${files.length} files since ${shortBase}`);

  const present = files.filter((file) => existsSync(path.join(ROOT, file)));
  const formatted = present.filter((file) => FORMATTABLE.test(file) && !FORMAT_IGNORED.test(file));
  const linted = present.filter((file) => CODE.test(file));
  const codeChanged = files.some((file) => CODE.test(file));
  const configChanged = files.some((file) => CONFIG.test(file));
  const contextChanged = files.some((file) => CONTEXT.test(file));
  const docsOnly = files.every((file) => DOCS.test(file));
  const statuses = git("diff", "--name-status", "--no-renames", base, "--");

  // Removing a file can strand an export; adding one can strand a dependency.
  const addedOrDeleted =
    untracked.length > 0 ||
    statuses.some((line) => line.startsWith("A\t") || line.startsWith("D\t"));

  const steps: Step[] = [];
  const skipped: string[] = [];

  if (configChanged) {
    // A settings change can break files this diff never touched, so go repo-wide.
    steps.push({
      name: "format (all files; config changed)",
      args: ["oxfmt", "--check", ".", "!**/_generated/**", "!**/routeTree.gen.ts"],
    });
  } else if (formatted.length > 0) {
    steps.push({
      name: `format (${formatted.length} files)`,
      args: ["oxfmt", "--check", ...formatted],
    });
  }

  if (docsOnly) {
    skipped.push("lint, typecheck and fallow: documentation only");
  } else {
    if (configChanged) {
      steps.push({
        name: "lint (all files; config changed)",
        args: ["oxlint", "--deny-warnings", "--report-unused-disable-directives-severity=error"],
      });
    } else if (linted.length > 0) {
      // The same flags as `pnpm lint`, so this gate fails where CI would.
      steps.push({
        name: `lint (${linted.length} files)`,
        args: [
          "oxlint",
          "--deny-warnings",
          "--report-unused-disable-directives-severity=error",
          ...linted,
        ],
      });
    }

    if (codeChanged || configChanged) {
      steps.push({
        name: "test (all files; a subset is not faster at this size)",
        args: ["vitest", "run"],
      });
      steps.push({ name: "typecheck", args: ["tsc", "--noEmit"] });
      steps.push({ name: "typecheck:convex", args: ["tsc", "-p", "convex", "--noEmit"] });
    } else if (!contextChanged) {
      skipped.push("typecheck: no .ts/.tsx changed");
    }

    if (addedOrDeleted || configChanged) {
      steps.push({ name: "fallow dead-code", args: ["fallow", "dead-code"] });
    } else {
      skipped.push("fallow: no file added or deleted");
    }
  }

  // Only the budget test reads the measured docs, so a docs-only diff still runs it.
  if (contextChanged && !codeChanged && !configChanged) {
    steps.push({
      name: "test (agent context budget)",
      args: ["vitest", "run", "tools/agent-context/agent-context.test.ts"],
    });
  }

  if (!codeChanged && !configChanged && !contextChanged) {
    skipped.push("tests: no code, config or measured agent docs changed");
  }

  const results = await Promise.all(steps.map((step) => runStep(step)));
  const summary = ["check:changed summary"];

  for (const result of results) {
    summary.push(`  ${result.ok ? "pass" : "FAIL"}  ${result.name}  ${result.seconds}s`);
  }

  for (const note of skipped) summary.push(`  skipped  ${note}`);

  console.log(`\n${summary.join("\n")}`);

  if (results.some((result) => !result.ok)) {
    process.exitCode = 1;
  } else if (inputKey(base, files) !== key) {
    console.log("  pass not cached: files changed during the run");
  } else {
    writeCache(key, summary);
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

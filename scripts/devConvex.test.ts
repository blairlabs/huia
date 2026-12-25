import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vite-plus/test";

const ROOT = path.resolve(import.meta.dirname, "..");
const cleanups: (() => void)[] = [];

afterAll(() => {
  for (const cleanup of cleanups) cleanup();
});

/** Stands in for the Convex CLI: it starts a child that outlives it, and stops that child only on SIGINT. */
const STAND_IN_CLI = `import { spawn } from "node:child_process";
const backend = spawn("sleep", ["60"], { stdio: "ignore" });
process.on("SIGINT", () => {
  backend.once("exit", () => process.exit(130));
  backend.kill("SIGTERM");
});
console.log("args " + process.argv.slice(2).join(" "));
console.log("backend " + backend.pid);
`;

/** Copies the script into a checkout whose Convex CLI is the stand-in, because the script finds the CLI from its own path. */
function createCheckout(): string {
  const checkout = mkdtempSync(path.join(tmpdir(), "dev-convex-"));
  cleanups.push(() => rmSync(checkout, { recursive: true, force: true }));

  for (const source of ["package.json", "shared", "scripts/lib", "scripts/devConvex.ts"]) {
    cpSync(path.join(ROOT, source), path.join(checkout, source), { recursive: true });
  }

  const cli = path.join(checkout, "node_modules/convex/bin");
  mkdirSync(cli, { recursive: true });
  writeFileSync(path.join(cli, "main.js"), STAND_IN_CLI);
  writeFileSync(path.join(cli, "package.json"), '{ "type": "module" }');

  for (const dependency of ["effect", "@effect"]) {
    symlinkSync(
      path.join(ROOT, "node_modules", dependency),
      path.join(checkout, "node_modules", dependency),
    );
  }

  return checkout;
}

/** Each signal runs in its own checkout, so they run at once. */
describe.concurrent("devConvex", () => {
  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 1],
    ["SIGHUP", 1],
  ] as const)("%s leaves no backend running and exits %i", async (signal, expected) => {
    const script = path.join(createCheckout(), "scripts/devConvex.ts");

    const parent = spawn(process.execPath, [script, "--once", "--typecheck", "disable"], {
      stdio: ["ignore", "pipe", "inherit"],
    });

    cleanups.push(() => parent.kill("SIGKILL"));
    let output = "";
    let backend = 0;

    cleanups.push(() => {
      if (backend !== 0) spawnSync("kill", ["-KILL", String(backend)]);
    });

    parent.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const started = /backend (\d+)\n/.exec(output);

      if (!started || backend !== 0) return;
      backend = Number(started[1]);
      parent.kill(signal);
    });

    const code = await new Promise<number | null>((resolve) => {
      parent.on("exit", (exitCode) => resolve(exitCode));
    });

    expect(output).toContain("args dev --once --typecheck disable\n");
    expect(code).toBe(expected);
    expect(backend).toBeGreaterThan(0);
    expect(() => process.kill(backend, 0)).toThrow("ESRCH");
  });
});

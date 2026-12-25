import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vite-plus/test";

const FIXTURES = mkdtempSync(path.join(tmpdir(), "process-group-"));
const parents: ReturnType<typeof spawn>[] = [];

afterAll(() => {
  for (const parent of parents) parent.kill("SIGKILL");

  rmSync(FIXTURES, { recursive: true });
});

const moduleUrl = (file: string) => JSON.stringify(path.join(import.meta.dirname, file));

/** Runs a script whose process group holds one shell child per entry of `children`, and signals the script once `stop.at` is printed. `forceKillAfterMs` replaces the group's default wait before `SIGKILL`. `exitMs` is how long the script took to exit after that signal. */
async function runGroup(
  children: Readonly<Record<string, string>>,
  stop?: { readonly at: string; readonly signal: NodeJS.Signals },
  forceKillAfterMs?: number,
) {
  const script = path.join(mkdtempSync(path.join(FIXTURES, "case-")), "script.ts");
  const effect = JSON.stringify(import.meta.resolve("effect"));

  writeFileSync(
    script,
    `import { Effect } from ${effect};
import { exitWithRecordedCode, runScript } from ${moduleUrl("cli.ts")};
import { acquireProcessGroup } from ${moduleUrl("processes.ts")};

runScript(
  Effect.scoped(
    Effect.gen(function* () {
      const group = yield* acquireProcessGroup(${forceKillAfterMs ?? ""});

      for (const [name, command] of Object.entries(${JSON.stringify(children)})) {
        const [file, ...args] = command.startsWith("/") ? [command] : ["sh", "-c", command];
        yield* group.start({ name, command: file, args, env: process.env, cwd: process.cwd() });
      }

      yield* group.stopped;
    }),
  ),
  { teardown: exitWithRecordedCode },
);
`,
  );

  const parent = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
  parents.push(parent);
  let output = "";
  let signalledAt = 0;

  parent.stdout.on("data", (chunk: Buffer) => {
    const waiting = stop !== undefined && !output.includes(stop.at);
    output += chunk.toString();

    if (waiting && output.includes(stop.at)) {
      signalledAt = performance.now();
      parent.kill(stop.signal);
    }
  });

  const code = await new Promise<number | null>((resolve) => {
    parent.on("close", (exitCode) => resolve(exitCode));
  });

  return { code, output, exitMs: performance.now() - signalledAt };
}

/** Each test runs its own script, so they run at once and the force-kill one sets the pace. */
describe.concurrent("process group", () => {
  it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
    "%s stops every child and its descendants and exits 0",
    async (signal) => {
      const { code, output } = await runGroup(
        { app: "sleep 60 & echo child $!; wait" },
        { at: "child ", signal },
      );

      const descendant = Number(/child (\d+)/.exec(output)?.[1]);

      expect(code).toBe(0);
      expect(output).toMatch(/^app │ child \d+\n$/);
      expect(() => process.kill(descendant, 0)).toThrow("ESRCH");
    },
  );

  it("a child that fails stops the others and exits 1", async () => {
    const { code, output } = await runGroup({ app: "sleep 60", api: "exit 3" });

    expect(code).toBe(1);
    expect(output).toBe("api │ exited (code 3)\n");
  });

  it("a child that finishes cleanly stops the others and exits 0", async () => {
    const { code, output } = await runGroup({ app: "sleep 60", api: "exit 0" });

    expect(code).toBe(0);
    expect(output).toBe("api │ exited (code 0)\n");
  });

  it("a child that cannot start is named and exits 1", async () => {
    const { code, output } = await runGroup({ app: "sleep 60", api: "/nope/missing" });

    expect(code).toBe(1);
    expect(output).toContain("api │ failed to start: ");
    expect(output).toContain("/nope/missing");
  });

  /** Killed one after the other, the two children would take at least two waits. */
  it("children that ignore SIGTERM are killed together after the force-kill wait", async () => {
    const stubborn = "trap '' TERM; echo up; for i in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 1; done";

    const { code, exitMs } = await runGroup(
      { app: stubborn, api: `sleep 0.5; ${stubborn}` },
      { at: "api │ up", signal: "SIGTERM" },
      1000,
    );

    expect(code).toBe(0);
    expect(exitMs).toBeGreaterThanOrEqual(1000);
    expect(exitMs).toBeLessThan(1900);
  });
});

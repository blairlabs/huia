import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test } from "vite-plus/test";

const parents: ReturnType<typeof spawn>[] = [];

afterEach(() => {
  for (const parent of parents.splice(0)) parent.kill("SIGKILL");
});

const moduleUrl = (file: string) => JSON.stringify(path.join(import.meta.dirname, file));

/** Runs a script whose process group holds one shell child per entry of `children`, and signals the script once `stopAt` is printed. */
async function runGroup(
  children: Readonly<Record<string, string>>,
  stop?: { readonly at: string; readonly signal: NodeJS.Signals },
) {
  const script = path.join(mkdtempSync(path.join(tmpdir(), "process-group-")), "script.ts");
  const effect = JSON.stringify(import.meta.resolve("effect"));

  writeFileSync(
    script,
    `import { Effect } from ${effect};
import { exitWithRecordedCode, runScript } from ${moduleUrl("cli.ts")};
import { acquireProcessGroup } from ${moduleUrl("processes.ts")};

runScript(
  Effect.scoped(
    Effect.gen(function* () {
      const group = yield* acquireProcessGroup;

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

  parent.stdout.on("data", (chunk: Buffer) => {
    const waiting = stop !== undefined && !output.includes(stop.at);
    output += chunk.toString();

    if (waiting && output.includes(stop.at)) parent.kill(stop.signal);
  });

  const code = await new Promise<number | null>((resolve) => {
    parent.on("close", (exitCode) => resolve(exitCode));
  });

  return { code, output };
}

test.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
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

test("a child that fails stops the others and exits 1", async () => {
  const { code, output } = await runGroup({ app: "sleep 60", api: "exit 3" });

  expect(code).toBe(1);
  expect(output).toBe("api │ exited (code 3)\n");
});

test("a child that finishes cleanly stops the others and exits 0", async () => {
  const { code, output } = await runGroup({ app: "sleep 60", api: "exit 0" });

  expect(code).toBe(0);
  expect(output).toBe("api │ exited (code 0)\n");
});

test("a child that cannot start is named and exits 1", async () => {
  const { code, output } = await runGroup({ app: "sleep 60", api: "/nope/missing" });

  expect(code).toBe(1);
  expect(output).toContain("api │ failed to start: ");
  expect(output).toContain("/nope/missing");
});

test("children that ignore SIGTERM are killed together after five seconds", async () => {
  const stubborn = "trap '' TERM; echo up; for i in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 1; done";
  const startedAt = Date.now();

  const { code } = await runGroup(
    { app: stubborn, api: `sleep 0.5; ${stubborn}` },
    { at: "api │ up", signal: "SIGTERM" },
  );

  expect(code).toBe(0);
  expect(Date.now() - startedAt).toBeLessThan(9000);
}, 15_000);

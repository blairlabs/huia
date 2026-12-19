import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import type { Server } from "node:http";
import path from "node:path";
import { Predicate } from "effect";
import { afterEach, expect, test } from "vite-plus/test";

const SCRIPT = path.join(import.meta.dirname, "mcp-oauth-check.ts");
const RUN_TIMEOUT_MS = 15_000;
const children: ChildProcess[] = [];
const servers: Server[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");

  for (const server of servers.splice(0)) server.close();
});

type Outcome = { code: number | null; stdout: string; stderr: string };

function run(args: string[]): Promise<Outcome> {
  const child = spawn(process.execPath, [SCRIPT, ...args], { stdio: "pipe" });
  children.push(child);
  let stdout = "";
  let stderr = "";

  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });

  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  return new Promise((resolve) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), RUN_TIMEOUT_MS);

    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function answeringEverythingWith200(): Promise<string> {
  const server = createServer((_req, res) => {
    res.writeHead(200).end("{}");
  });

  servers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  return `http://127.0.0.1:${Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0}`;
}

test("exits 1 with usage when arguments are missing", async () => {
  const outcome = await run([]);

  expect(outcome.code).toBe(1);
  expect(outcome.stderr).toContain(
    "Usage: node scripts/mcp-oauth-check.ts <app url> <email> <password>",
  );
});

test("fails fast with the first failed assertion", async () => {
  const outcome = await run([await answeringEverythingWith200(), "a@example.com", "pw"]);

  expect(outcome.code).toBe(1);
  expect(outcome.stderr).toContain("FAILED: GET /mcp returns 405 (got 200)");
});

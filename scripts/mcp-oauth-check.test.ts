import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import type { RequestListener, Server } from "node:http";
import path from "node:path";
import { Predicate } from "effect";
import { afterAll, describe, expect, it } from "vite-plus/test";

const SCRIPT = path.join(import.meta.dirname, "mcp-oauth-check.ts");
const RUN_TIMEOUT_MS = 15_000;
const children: ChildProcess[] = [];
const servers: Server[] = [];

afterAll(() => {
  for (const child of children) child.kill("SIGKILL");

  for (const server of servers) server.close();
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

async function appAnswering(answer: RequestListener): Promise<string> {
  const server = createServer(answer);

  servers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();

  return `http://127.0.0.1:${Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0}`;
}

/** Each test runs the script against its own app, so they run at once. */
describe.concurrent("mcp-oauth-check", () => {
  it("exits 1 with usage when arguments are missing", async () => {
    const outcome = await run([]);

    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toContain("mcp-oauth-check [flags] <app-url> <email> <password>");
    expect(outcome.stderr).toContain("Missing required argument");
  });

  it("an empty password is a usage error, not a sign-in attempt", async () => {
    const outcome = await run(["http://127.0.0.1:1", "a@example.com", ""]);

    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toContain("mcp-oauth-check [flags] <app-url> <email> <password>");
    expect(outcome.stderr).toContain("password");
  });

  it("names the request when the app does not answer", async () => {
    const outcome = await run([
      await appAnswering((req) => req.socket.destroy()),
      "a@example.com",
      "pw",
    ]);

    expect(outcome.code).toBe(1);
    expect(outcome.stdout).toBe("");

    expect(outcome.stderr).toMatch(
      /^checkMcpEndpointGuards got no response: .*GET http:\/\/127\.0\.0\.1:\d+\/mcp.*\n$/,
    );
  });

  it("fails fast with the first failed assertion, reading a password that starts with a dash as a value", async () => {
    const outcome = await run([
      await appAnswering((_req, res) => res.writeHead(200).end("{}")),
      "a@example.com",
      "-pw",
    ]);

    expect(outcome.code).toBe(1);
    expect(outcome.stderr).toContain("FAILED: GET /mcp returns 405 (got 200)");
  });
});

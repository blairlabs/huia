import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Predicate } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { errnoCode } from "../../lib/errno.ts";
import {
  STRIPE_EMULATOR_PORT_ENV,
  STRIPE_EMULATOR_SECRET_KEY,
  STRIPE_EMULATOR_STATE_FILE_ENV,
} from "./config.ts";

const STARTUP_TIMEOUT_MS = 15_000;
const FIXTURES = mkdtempSync(path.join(tmpdir(), "stripe-emulator-"));
const children: ChildProcess[] = [];

/** One emulator, loaded with one checkout session, answers every request test. */
let origin = "";

beforeAll(async () => {
  ({ origin } = await startEmulator(
    stateFile(JSON.stringify({ checkoutSessions: { cs_1: { lineItems: [], session: {} } } })),
  ));
});

afterAll(() => {
  for (const child of children) child.kill();

  rmSync(FIXTURES, { recursive: true });
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

  return Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0;
}

function stateFile(content?: string): string {
  const file = path.join(mkdtempSync(path.join(FIXTURES, "case-")), "state.json");

  if (content !== undefined) writeFileSync(file, content);

  return file;
}

function spawnEmulator(port: number, state = stateFile()) {
  const child = spawn(process.execPath, [path.join(import.meta.dirname, "server.ts")], {
    env: {
      ...process.env,
      [STRIPE_EMULATOR_PORT_ENV]: String(port),
      [STRIPE_EMULATOR_STATE_FILE_ENV]: state,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  children.push(child);

  return child;
}

async function startEmulator(state?: string) {
  const port = await freePort();
  const child = spawnEmulator(port, state);

  await new Promise<void>((resolve, reject) => {
    setTimeout(() => reject(new Error("Stripe emulator did not start")), STARTUP_TIMEOUT_MS);
    child.on("exit", () => reject(new Error("Stripe emulator exited before listening")));
    child.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) resolve();
    });
  });

  return { child, origin: `http://127.0.0.1:${port}` };
}

describe.concurrent("Stripe emulator server", () => {
  it("the Stripe emulator answers a malformed JSON body with 400 invalid_request_error", async () => {
    const response = await fetch(`${origin}/v1/customers`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${STRIPE_EMULATOR_SECRET_KEY}`,
        "content-type": "application/json",
      },
      body: "{nope",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        type: "invalid_request_error",
        message: "Invalid JSON request body. Send a valid JSON object.",
      },
    });
  });

  it("the Stripe emulator rejects a malformed request without a valid key with 401 before parsing it", async () => {
    const response = await fetch(`${origin}/v1/customers`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{nope",
    });

    expect(response.status).toBe(401);
  });

  it("the Stripe emulator serves its index page with the state from the file it is given", async () => {
    const response = await fetch(origin);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain("Stripe emulator");
    expect(html).toContain("1 checkout sessions");
  });

  it("the Stripe emulator requires its key for an absolute-form request target to an API path", async () => {
    const { host, hostname, port } = new URL(origin);

    const response = await new Promise<string>((resolve) => {
      let received = "";

      const socket = connect(Number(port), hostname, () => {
        socket.write(
          `POST ${origin}/v1/customers?limit=3 HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\nContent-Length: 5\r\nConnection: close\r\n\r\n{nope`,
        );
      });

      socket.on("data", (chunk: Buffer) => {
        received += chunk.toString();
      });
      socket.on("close", () => resolve(received));
    });

    expect(response).toMatch(/^HTTP\/1\.1 401 /);
    expect(response).toContain("Invalid API Key provided");
  });

  it("the Stripe emulator names the address and exits with 1 when its port is taken", async () => {
    const { port, host } = new URL(origin);
    const child = spawnEmulator(Number(port));
    let stderr = "";

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const exitCode = await new Promise((resolve) => {
      child.on("close", resolve);
    });

    expect(exitCode).toBe(1);
    expect(stderr).toContain(`could not listen on http://${host} (EADDRINUSE)`);
  });

  it("the Stripe emulator stops at once while a client holds a request open", async () => {
    const emulator = await startEmulator();
    const { hostname, port } = new URL(emulator.origin);
    const socket = connect(Number(port), hostname);

    socket.on("error", (error) => {
      if (errnoCode(error) !== "ECONNRESET") throw error;
    });

    await new Promise<void>((resolve) => {
      socket.write("POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 5\r\n\r\n{", () => resolve());
    });

    const exited = new Promise((resolve) => {
      emulator.child.on("exit", () => resolve("exited"));
    });

    emulator.child.kill("SIGTERM");

    const outcome = await Promise.race([
      exited,
      new Promise((resolve) => {
        setTimeout(() => resolve("still running"), 3000);
      }),
    ]);

    socket.destroy();
    expect(outcome).toBe("exited");
  });
});

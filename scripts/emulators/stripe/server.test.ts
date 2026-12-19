import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { Predicate } from "effect";
import { afterEach, expect, test } from "vite-plus/test";
import { STRIPE_EMULATOR_PORT_ENV, STRIPE_EMULATOR_SECRET_KEY } from "./config.ts";

const STARTUP_TIMEOUT_MS = 15_000;
const children: ChildProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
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

async function startEmulator(): Promise<string> {
  const port = await freePort();

  const child = spawn(process.execPath, [path.join(import.meta.dirname, "server.ts")], {
    env: { ...process.env, [STRIPE_EMULATOR_PORT_ENV]: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  });

  children.push(child);

  await new Promise<void>((resolve, reject) => {
    setTimeout(() => reject(new Error("Stripe emulator did not start")), STARTUP_TIMEOUT_MS);
    child.on("exit", () => reject(new Error("Stripe emulator exited before listening")));
    child.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) resolve();
    });
  });

  return `http://127.0.0.1:${port}`;
}

test("the Stripe emulator answers a malformed JSON body with 400 invalid_request_error", async () => {
  const origin = await startEmulator();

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

test("the Stripe emulator still serves its index page", async () => {
  const origin = await startEmulator();
  const response = await fetch(origin);

  expect(response.status).toBe(200);
  expect(await response.text()).toContain("Stripe emulator");
});

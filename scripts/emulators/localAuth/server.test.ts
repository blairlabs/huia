import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Predicate } from "effect";
import { afterEach, expect, test } from "vite-plus/test";

const STARTUP_TIMEOUT_MS = 15_000;
const SERVER = path.join(import.meta.dirname, "server.ts");
const children: ChildProcess[] = [];

const ACCOUNT = {
  subject: "ada",
  email: "ada@example.com",
  givenName: "Ada",
  familyName: "Lovelace",
};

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

function files(seed: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "local-auth-"));
  const seedPath = path.join(dir, "seed.json");
  writeFileSync(seedPath, seed);

  return { dir, seedPath, keyPath: path.join(dir, "key.pem") };
}

function args(port: number, seedPath: string, keyPath: string): string[] {
  return [
    SERVER,
    "--port",
    String(port),
    "--issuer",
    `http://127.0.0.1:${port}/`,
    "--seed",
    seedPath,
    "--key",
    keyPath,
  ];
}

async function startServer(): Promise<string> {
  const { seedPath, keyPath } = files(JSON.stringify({ accounts: [ACCOUNT] }));
  const port = await freePort();
  const child = spawn(process.execPath, args(port, seedPath, keyPath), { stdio: "pipe" });
  children.push(child);

  await new Promise<void>((resolve, reject) => {
    setTimeout(() => reject(new Error("Local auth server did not start")), STARTUP_TIMEOUT_MS);
    child.on("exit", () => reject(new Error("Local auth server exited before listening")));
    child.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) resolve();
    });
  });

  return `http://127.0.0.1:${port}`;
}

function startupFailure(
  seed: string,
  keyPathFor: (dir: string) => string,
  prepare?: (keyPath: string) => void,
) {
  const { dir, seedPath } = files(seed);
  const keyPath = keyPathFor(dir);
  prepare?.(keyPath);

  return spawnSync(process.execPath, args(40_000, seedPath, keyPath), {
    encoding: "utf8",
    timeout: STARTUP_TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
}

test("an avatar path with invalid percent-encoding is a 400 invalid_request", async () => {
  const origin = await startServer();
  const response = await fetch(`${origin}/avatars/%E0%A4%A`);

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "invalid_request" });
});

test("a known avatar still renders as an SVG", async () => {
  const origin = await startServer();
  const response = await fetch(`${origin}/avatars/ada`);

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/svg+xml");
});

const defaultKey = (dir: string) => path.join(dir, "key.pem");

test("exits 1 naming the seed when it is not valid JSON", () => {
  const result = startupFailure("{nope", defaultKey);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("is not valid JSON");
});

test("exits 1 naming the seed when it has no accounts", () => {
  const result = startupFailure("{}", defaultKey);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("is missing its accounts");
});

test("exits 1 naming the key when it is not a private key", () => {
  const result = startupFailure(JSON.stringify({ accounts: [] }), defaultKey, (keyPath) => {
    writeFileSync(keyPath, "not a key");
  });

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("is not a valid PKCS#8 private key");
});

test("exits 1 naming the key when it cannot be written", () => {
  const result = startupFailure(
    JSON.stringify({ accounts: [] }),
    (dir) => path.join(dir, "blocker", "key.pem"),
    (keyPath) => {
      writeFileSync(path.dirname(keyPath), "");
    },
  );

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("could not be written");
});

import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect, Layer, Predicate, Result } from "effect";
import { FetchHttpClient } from "effect/http";
import { afterEach, expect, test } from "vite-plus/test";
import { StripeEmulatorResetError, resetStripeEmulator } from "./reset.ts";

const servers: Server[] = [];

const reset = (files: Parameters<typeof resetStripeEmulator>[0]) =>
  Effect.runPromise(
    Effect.result(resetStripeEmulator(files)).pipe(
      Effect.provide(Layer.merge(NodeServices.layer, FetchHttpClient.layer)),
    ),
  );

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function workDir(): string {
  return mkdtempSync(path.join(tmpdir(), "stripe-reset-"));
}

function savedPorts(dir: string, ports: Record<string, number>): string {
  const file = path.join(dir, "ports.json");
  writeFileSync(file, JSON.stringify(ports));

  return file;
}

async function listening(status: number): Promise<number> {
  const server = createServer((_req, res) => {
    res.writeHead(status).end();
  });

  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();

  return Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0;
}

test("resetStripeEmulator removes the state file when no emulator port is saved", async () => {
  const dir = workDir();
  const stateFile = path.join(dir, "state.json");
  writeFileSync(stateFile, "{}");

  const result = await reset({ stateFile, portsFile: savedPorts(dir, {}) });

  expect(result).toEqual(Result.succeed(undefined));
  expect(existsSync(stateFile)).toBe(false);
});

test("resetStripeEmulator keeps the state file when the running emulator resets itself", async () => {
  const dir = workDir();
  const stateFile = path.join(dir, "state.json");
  writeFileSync(stateFile, "{}");
  const port = await listening(200);

  const result = await reset({
    stateFile,
    portsFile: savedPorts(dir, { stripe: port }),
  });

  expect(result).toEqual(Result.succeed(undefined));
  expect(existsSync(stateFile)).toBe(true);
});

test("resetStripeEmulator falls back to removing the state file when the emulator refuses", async () => {
  const dir = workDir();
  const stateFile = path.join(dir, "state.json");
  writeFileSync(stateFile, "{}");
  const port = await listening(409);

  const result = await reset({
    stateFile,
    portsFile: savedPorts(dir, { stripe: port }),
  });

  expect(result).toEqual(Result.succeed(undefined));
  expect(existsSync(stateFile)).toBe(false);
});

test("resetStripeEmulator falls back to removing the state file when nothing is listening", async () => {
  const dir = workDir();
  const stateFile = path.join(dir, "state.json");
  writeFileSync(stateFile, "{}");
  const port = await listening(200);
  servers.pop()?.close();

  const result = await reset({
    stateFile,
    portsFile: savedPorts(dir, { stripe: port }),
  });

  expect(result).toEqual(Result.succeed(undefined));
  expect(existsSync(stateFile)).toBe(false);
});

test("resetStripeEmulator fails with PortsUnreadable when the saved ports cannot be read", async () => {
  const dir = workDir();
  const portsFile = path.join(dir, "ports.json");
  mkdirSync(portsFile);

  const failure = Result.getOrThrow(
    Result.flip(await reset({ stateFile: path.join(dir, "state.json"), portsFile })),
  );

  expect(failure).toBeInstanceOf(StripeEmulatorResetError);
  expect(failure).toMatchObject({ operation: "resetStripeEmulator", reason: "PortsUnreadable" });
});

test("resetStripeEmulator fails with StateFileNotRemoved when the state file cannot be removed", async () => {
  const dir = workDir();
  const stateFile = path.join(dir, "state");
  mkdirSync(path.join(stateFile, "inner"), { recursive: true });

  const failure = Result.getOrThrow(
    Result.flip(await reset({ stateFile, portsFile: savedPorts(dir, {}) })),
  );

  expect(failure).toMatchObject({ reason: "StateFileNotRemoved" });
  expect(failure.cause).toBeDefined();
});

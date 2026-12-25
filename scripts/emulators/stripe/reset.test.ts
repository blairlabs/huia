import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { layer } from "@effect/vitest";
import { Effect, Layer, Predicate, Result } from "effect";
import { FetchHttpClient } from "effect/http";
import { afterEach, expect } from "vite-plus/test";
import { StripeEmulatorResetError, resetStripeEmulator } from "./reset.ts";

const servers: Server[] = [];

const reset = (files: Parameters<typeof resetStripeEmulator>[0]) =>
  Effect.result(resetStripeEmulator(files));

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

layer(Layer.merge(NodeServices.layer, FetchHttpClient.layer), { excludeTestServices: true })(
  (it) => {
    it.effect("resetStripeEmulator removes the state file when no emulator port is saved", () =>
      Effect.gen(function* () {
        const dir = workDir();
        const stateFile = path.join(dir, "state.json");
        writeFileSync(stateFile, "{}");

        const result = yield* reset({ stateFile, portsFile: savedPorts(dir, {}) });

        expect(result).toEqual(Result.succeed(undefined));
        expect(existsSync(stateFile)).toBe(false);
      }),
    );

    it.effect(
      "resetStripeEmulator keeps the state file when the running emulator resets itself",
      () =>
        Effect.gen(function* () {
          const dir = workDir();
          const stateFile = path.join(dir, "state.json");
          writeFileSync(stateFile, "{}");
          const port = yield* Effect.promise(() => listening(200));

          const result = yield* reset({
            stateFile,
            portsFile: savedPorts(dir, { stripe: port }),
          });

          expect(result).toEqual(Result.succeed(undefined));
          expect(existsSync(stateFile)).toBe(true);
        }),
    );

    it.effect(
      "resetStripeEmulator falls back to removing the state file when the emulator refuses",
      () =>
        Effect.gen(function* () {
          const dir = workDir();
          const stateFile = path.join(dir, "state.json");
          writeFileSync(stateFile, "{}");
          const port = yield* Effect.promise(() => listening(409));

          const result = yield* reset({
            stateFile,
            portsFile: savedPorts(dir, { stripe: port }),
          });

          expect(result).toEqual(Result.succeed(undefined));
          expect(existsSync(stateFile)).toBe(false);
        }),
    );

    it.effect(
      "resetStripeEmulator falls back to removing the state file when nothing is listening",
      () =>
        Effect.gen(function* () {
          const dir = workDir();
          const stateFile = path.join(dir, "state.json");
          writeFileSync(stateFile, "{}");
          const port = yield* Effect.promise(() => listening(200));
          servers.pop()?.close();

          const result = yield* reset({
            stateFile,
            portsFile: savedPorts(dir, { stripe: port }),
          });

          expect(result).toEqual(Result.succeed(undefined));
          expect(existsSync(stateFile)).toBe(false);
        }),
    );

    it.effect(
      "resetStripeEmulator fails with PortsUnreadable when the saved ports cannot be read",
      () =>
        Effect.gen(function* () {
          const dir = workDir();
          const portsFile = path.join(dir, "ports.json");
          mkdirSync(portsFile);

          const failure = Result.getOrThrow(
            Result.flip(yield* reset({ stateFile: path.join(dir, "state.json"), portsFile })),
          );

          expect(failure).toBeInstanceOf(StripeEmulatorResetError);
          expect(failure).toMatchObject({
            operation: "resetStripeEmulator",
            reason: "PortsUnreadable",
          });
        }),
    );

    it.effect(
      "resetStripeEmulator fails with StateFileNotRemoved when the state file cannot be removed",
      () =>
        Effect.gen(function* () {
          const dir = workDir();
          const stateFile = path.join(dir, "state");
          mkdirSync(path.join(stateFile, "inner"), { recursive: true });

          const failure = Result.getOrThrow(
            Result.flip(yield* reset({ stateFile, portsFile: savedPorts(dir, {}) })),
          );

          expect(failure).toMatchObject({ reason: "StateFileNotRemoved" });
          expect(failure.cause).toBeDefined();
        }),
    );
  },
);

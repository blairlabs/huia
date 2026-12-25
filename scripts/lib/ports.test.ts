import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Cause, Effect, Exit } from "effect";
import { layer } from "@effect/vitest";
import { afterEach, expect } from "vite-plus/test";
import {
  allocatePorts,
  isPortFree,
  readSavedPorts,
  PortRangeExhaustedError,
  PortStateError,
} from "./ports.ts";

const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function stateFile(): string {
  return path.join(mkdtempSync(path.join(tmpdir(), "ports-")), "ports.json");
}

function occupy(port: number): Promise<void> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve());
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () => {
      servers.push(server);
      resolve();
    });
  });
}

layer(NodeServices.layer)((it) => {
  it.effect("no saved ports file means no saved ports", () =>
    Effect.gen(function* () {
      expect(yield* readSavedPorts(stateFile())).toEqual({});
    }),
  );

  it.effect("saved ports keep only numeric entries", () =>
    Effect.gen(function* () {
      const file = stateFile();
      writeFileSync(file, JSON.stringify({ app: 3000, auth: "x", site: 4000 }));

      expect(yield* readSavedPorts(file)).toEqual({ app: 3000, site: 4000 });
    }),
  );

  it.effect("a saved ports file with invalid content is ignored", () =>
    Effect.gen(function* () {
      const file = stateFile();
      writeFileSync(file, "{not json");

      expect(yield* readSavedPorts(file)).toEqual({});
    }),
  );

  it.effect("a saved ports file that cannot be read is reported with its path and code", () =>
    Effect.gen(function* () {
      const file = stateFile();
      mkdirSync(file);

      const failure = yield* Effect.flip(readSavedPorts(file));

      expect(failure).toBeInstanceOf(PortStateError);
      expect(failure).toMatchObject({
        operation: "readSavedPorts",
        reason: "ReadFailed",
        path: file,
        errorCode: "EISDIR",
      });
    }),
  );

  it.effect("allocation persists the ports it chose next to the saved ones", () =>
    Effect.gen(function* () {
      const file = stateFile();
      writeFileSync(file, JSON.stringify({ other: 1234 }));

      const ports = yield* allocatePorts([{ name: "app", preferredPort: 45_200 }], file);

      expect(ports.app).toBeGreaterThanOrEqual(45_200);
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ other: 1234, app: ports.app });
    }),
  );

  it.effect("allocation skips a port that is already in use", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => occupy(45_300));

      const ports = yield* allocatePorts([{ name: "app", preferredPort: 45_300 }], stateFile());

      expect(ports.app).toBeGreaterThan(45_300);
    }),
  );

  it.effect("allocation reports a saved ports file it cannot write", () =>
    Effect.gen(function* () {
      const file = path.join(stateFile(), "missing-directory", "ports.json");

      const failure = yield* Effect.flip(
        allocatePorts([{ name: "app", preferredPort: 45_400 }], file),
      );

      expect(failure).toBeInstanceOf(PortStateError);
      expect(failure).toMatchObject({
        operation: "allocatePorts",
        reason: "WriteFailed",
        path: file,
        errorCode: "ENOENT",
      });
    }),
  );

  it.effect("allocation reports the last port it tried when every port is taken", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() =>
        Promise.all(Array.from({ length: 101 }, (_, offset) => occupy(45_500 + offset))),
      );

      const failure = yield* Effect.flip(
        allocatePorts([{ name: "app", preferredPort: 45_500 }], stateFile()),
      );

      expect(failure).toBeInstanceOf(PortRangeExhaustedError);
      expect(failure).toMatchObject({
        service: "app",
        firstPort: 45_500,
        lastPort: 45_600,
        message: expect.stringContaining("45500-45600"),
      });
    }),
  );

  it.effect("a port in use is not free", () =>
    Effect.gen(function* () {
      yield* Effect.promise(() => occupy(45_700));

      expect(yield* isPortFree(45_700)).toBe(false);
    }),
  );

  it.effect("a port outside the valid range is a defect, not a probe failure", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(isPortFree(70_000));

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toMatchObject({
        code: "ERR_SOCKET_BAD_PORT",
      });
    }),
  );
});

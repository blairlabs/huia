import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { afterEach, expect, test } from "vite-plus/test";
import {
  allocatePorts,
  isPortFree,
  readSavedPorts,
  PortRangeExhaustedError,
  PortStateError,
} from "./ports.ts";

const servers: Server[] = [];

function run<A, E>(program: Effect.Effect<A, E, NodeServices.NodeServices>): Promise<A> {
  return Effect.runPromise(Effect.provide(program, NodeServices.layer));
}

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

test("no saved ports file means no saved ports", async () => {
  expect(await run(readSavedPorts(stateFile()))).toEqual({});
});

test("saved ports keep only numeric entries", async () => {
  const file = stateFile();
  writeFileSync(file, JSON.stringify({ app: 3000, auth: "x", site: 4000 }));

  expect(await run(readSavedPorts(file))).toEqual({ app: 3000, site: 4000 });
});

test("a saved ports file with invalid content is ignored", async () => {
  const file = stateFile();
  writeFileSync(file, "{not json");

  expect(await run(readSavedPorts(file))).toEqual({});
});

test("a saved ports file that cannot be read is reported with its path and code", async () => {
  const file = stateFile();
  mkdirSync(file);

  const failure = await run(Effect.flip(readSavedPorts(file)));

  expect(failure).toBeInstanceOf(PortStateError);
  expect(failure).toMatchObject({
    operation: "readSavedPorts",
    reason: "ReadFailed",
    path: file,
    errorCode: "EISDIR",
  });
});

test("allocation persists the ports it chose next to the saved ones", async () => {
  const file = stateFile();
  writeFileSync(file, JSON.stringify({ other: 1234 }));

  const ports = await run(allocatePorts([{ name: "app", preferredPort: 45_200 }], file));

  expect(ports.app).toBeGreaterThanOrEqual(45_200);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ other: 1234, app: ports.app });
});

test("allocation skips a port that is already in use", async () => {
  await occupy(45_300);

  const ports = await run(allocatePorts([{ name: "app", preferredPort: 45_300 }], stateFile()));

  expect(ports.app).toBeGreaterThan(45_300);
});

test("allocation reports a saved ports file it cannot write", async () => {
  const file = path.join(stateFile(), "missing-directory", "ports.json");

  const failure = await run(
    Effect.flip(allocatePorts([{ name: "app", preferredPort: 45_400 }], file)),
  );

  expect(failure).toBeInstanceOf(PortStateError);
  expect(failure).toMatchObject({
    operation: "allocatePorts",
    reason: "WriteFailed",
    path: file,
    errorCode: "ENOENT",
  });
});

test("allocation reports the last port it tried when every port is taken", async () => {
  await Promise.all(Array.from({ length: 101 }, (_, offset) => occupy(45_500 + offset)));

  const failure = await run(
    Effect.flip(allocatePorts([{ name: "app", preferredPort: 45_500 }], stateFile())),
  );

  expect(failure).toBeInstanceOf(PortRangeExhaustedError);
  expect(failure).toMatchObject({
    service: "app",
    firstPort: 45_500,
    lastPort: 45_600,
    message: expect.stringContaining("45500-45600"),
  });
});

test("a port in use is not free", async () => {
  await occupy(45_700);

  expect(await run(isPortFree(45_700))).toBe(false);
});

test("a port outside the valid range is a defect, not a probe failure", async () => {
  await expect(run(isPortFree(70_000))).rejects.toMatchObject({ code: "ERR_SOCKET_BAD_PORT" });
});

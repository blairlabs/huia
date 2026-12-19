/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { Data, Predicate, Result } from "effect";
import { parseJson } from "../../shared/json.ts";
import { errnoCode } from "./errno.ts";

const STATE_FILE = path.resolve(import.meta.dirname, "../../.dev-ports.json");
const MAX_SCAN = 100;

/** Named port allocation request with a preferred starting port. */
export type PortRequest = { name: string; preferredPort: number };

/** Readonly map from service names to allocated TCP port numbers. */
export type Ports = Readonly<Record<string, number>>;

/** Failure returned when binding a port to test it fails for a reason other than the port being in use or the address family being unsupported. */
export class PortProbeError extends Data.TaggedError("PortProbeError")<{
  readonly operation: "isPortFree";
  readonly reason: "BindFailed";
  readonly port: number;
  readonly host: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when `.dev-ports.json` cannot be read or written. */
export class PortStateError extends Data.TaggedError("PortStateError")<{
  readonly operation: "readSavedPorts" | "allocatePorts";
  readonly reason: "ReadFailed" | "WriteFailed";
  readonly path: string;
  readonly errorCode: string | undefined;
  readonly message: string;
  readonly cause: unknown;
}> {}

/** Failure returned when no port from the preferred port up to the scan limit is free for a service. */
export class PortRangeExhaustedError extends Data.TaggedError("PortRangeExhaustedError")<{
  readonly operation: "allocatePorts";
  readonly reason: "NoFreePort";
  readonly name: string;
  readonly firstPort: number;
  readonly lastPort: number;
  readonly message: string;
}> {}

function listens(port: number, host: string): Promise<Result.Result<boolean, PortProbeError>> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", (cause: NodeJS.ErrnoException) => {
      if (cause.code === "EADDRINUSE") {
        resolve(Result.succeed(false));

        return;
      }

      if (cause.code === "EADDRNOTAVAIL" || cause.code === "EAFNOSUPPORT") {
        resolve(Result.succeed(true));

        return;
      }

      resolve(
        Result.fail(
          new PortProbeError({
            operation: "isPortFree",
            reason: "BindFailed",
            port,
            host,
            errorCode: cause.code,
            message: `Port ${port} on ${host} could not be tested (${cause.code ?? cause.message}). Check that this machine allows binding local ports and retry.`,
            cause,
          }),
        ),
      );
    });
    server.listen({ port, host, exclusive: true }, () =>
      server.close(() => resolve(Result.succeed(true))),
    );
  });
}

/**
 * Test whether `port` can be exclusively bound on both `127.0.0.1` and `::1`, treating unsupported address families as free.
 *
 * @returns Whether the port is free, or `PortProbeError` when binding fails for a reason other than the port being in use.
 */
export async function isPortFree(port: number): Promise<Result.Result<boolean, PortProbeError>> {
  const ipv4 = await listens(port, "127.0.0.1");

  if (Result.isFailure(ipv4) || !ipv4.success) return ipv4;

  return await listens(port, "::1");
}

/**
 * Read previously saved service ports from `.dev-ports.json`, or from `stateFile` when given.
 *
 * @returns The saved ports, or `{}` when the file is missing or its content is not a port map, or `PortStateError` when the file exists but cannot be read.
 */
export function readSavedPorts(
  stateFile = STATE_FILE,
): Result.Result<Record<string, number>, PortStateError> {
  let text: string;

  try {
    text = readFileSync(stateFile, "utf8");
  } catch (cause) {
    const errorCode = errnoCode(cause);

    if (errorCode === "ENOENT") return Result.succeed({});

    return Result.fail(
      new PortStateError({
        operation: "readSavedPorts",
        reason: "ReadFailed",
        path: stateFile,
        errorCode,
        message: `Saved ports could not be read from ${stateFile} (${errorCode ?? "unknown error"}). Fix the file permissions or delete it, then retry.`,
        cause,
      }),
    );
  }

  const parsed = parseJson(text);

  if (Result.isFailure(parsed) || !Predicate.isObject(parsed.success)) return Result.succeed({});

  return Result.succeed(
    Object.fromEntries(
      Object.entries(parsed.success).filter((entry): entry is [string, number] =>
        Predicate.isNumber(entry[1]),
      ),
    ),
  );
}

function saveState(
  stateFile: string,
  ports: Record<string, number>,
): Result.Result<void, PortStateError> {
  try {
    writeFileSync(stateFile, `${JSON.stringify(ports, null, 2)}\n`);

    return Result.succeed(undefined);
  } catch (cause) {
    const errorCode = errnoCode(cause);

    return Result.fail(
      new PortStateError({
        operation: "allocatePorts",
        reason: "WriteFailed",
        path: stateFile,
        errorCode,
        message: `Allocated ports could not be saved to ${stateFile} (${errorCode ?? "unknown error"}). Fix the file permissions and retry.`,
        cause,
      }),
    );
  }
}

/**
 * Allocate free loopback ports for `requests`, reusing saved ports when free or else scanning from `preferredPort` through `preferredPort + 100` inclusive, and persist them to `.dev-ports.json`.
 *
 * @returns The allocated ports, `PortProbeError` when a port cannot be tested, `PortRangeExhaustedError` when a service finds no free port, or `PortStateError` when the saved ports cannot be read or written.
 */
export async function allocatePorts(
  requests: readonly PortRequest[],
  stateFile = STATE_FILE,
): Promise<Result.Result<Ports, PortProbeError | PortRangeExhaustedError | PortStateError>> {
  const saved = readSavedPorts(stateFile);

  if (Result.isFailure(saved)) return Result.fail(saved.failure);
  const taken = new Set<number>();
  const ports: Record<string, number> = {};

  const claim = async (port: number): Promise<Result.Result<boolean, PortProbeError>> => {
    if (taken.has(port)) return Result.succeed(false);
    const free = await isPortFree(port);

    if (Result.isFailure(free) || !free.success) return free;
    taken.add(port);

    return Result.succeed(true);
  };

  for (const { name, preferredPort } of requests) {
    const savedPort = saved.success[name];

    if (savedPort !== undefined) {
      const claimed = await claim(savedPort);

      if (Result.isFailure(claimed)) return Result.fail(claimed.failure);

      if (claimed.success) {
        ports[name] = savedPort;
        continue;
      }
    }

    let port = preferredPort;
    let claimed = await claim(port);

    while (Result.isSuccess(claimed) && !claimed.success) {
      port += 1;

      if (port > preferredPort + MAX_SCAN) {
        return Result.fail(
          new PortRangeExhaustedError({
            operation: "allocatePorts",
            reason: "NoFreePort",
            name,
            firstPort: preferredPort,
            lastPort: port - 1,
            message: `No free port for ${name} in ${preferredPort}-${port - 1}. Stop other local servers and retry.`,
          }),
        );
      }

      claimed = await claim(port);
    }

    if (Result.isFailure(claimed)) return Result.fail(claimed.failure);
    ports[name] = port;
  }

  const stored = saveState(stateFile, { ...saved.success, ...ports });

  if (Result.isFailure(stored)) return Result.fail(stored.failure);

  return Result.succeed(ports);
}

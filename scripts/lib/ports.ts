/// <reference types="node" />
import { createServer } from "node:net";
import path from "node:path";
import { Data, Effect, FileSystem, Predicate, Result } from "effect";
import { shouldNeverHappen } from "../../shared/defects.ts";
import { parseJson } from "../../shared/json.ts";
import { failWithErrno } from "./errno.ts";

const STATE_FILE = path.resolve(import.meta.dirname, "../../.dev-ports.json");
const MAX_SCAN = 100;

/** Named port allocation request with a preferred starting port. */
export type PortRequest = { name: string; preferredPort: number };

/** Readonly map from service names to allocated TCP port numbers. */
export type Ports = Readonly<Record<string, number>>;

/**
 * Return the port allocated to `service`.
 *
 * @throws {Error} When no port was allocated, because every service gets one before it is used.
 */
export function portOf(ports: Ports, service: string): number {
  return ports[service] ?? shouldNeverHappen(`Expected a port allocated to ${service}`);
}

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
  readonly service: string;
  readonly firstPort: number;
  readonly lastPort: number;
  readonly message: string;
}> {}

function listens(port: number, host: string): Effect.Effect<boolean, PortProbeError> {
  return Effect.callback((resume) => {
    const server = createServer();
    server.once("error", (cause: NodeJS.ErrnoException) => {
      if (cause.code === "EADDRINUSE") {
        resume(Effect.succeed(false));

        return;
      }

      if (cause.code === "EADDRNOTAVAIL" || cause.code === "EAFNOSUPPORT") {
        resume(Effect.succeed(true));

        return;
      }

      resume(
        Effect.fail(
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
      server.close(() => resume(Effect.succeed(true))),
    );

    return Effect.sync(() => {
      server.close();
    });
  });
}

/**
 * Test whether `port` can be exclusively bound on both `127.0.0.1` and `::1`, treating unsupported address families as free.
 *
 * @returns Whether the port is free, or `PortProbeError` when binding fails for a reason other than the port being in use.
 */
export const isPortFree = Effect.fn("isPortFree")(function* (port: number) {
  return (yield* listens(port, "127.0.0.1")) && (yield* listens(port, "::1"));
});

/**
 * Read previously saved service ports from `.dev-ports.json`, or from `stateFile` when given.
 *
 * @returns The saved ports, or `{}` when the file is missing or its content is not a port map, or `PortStateError` when the file exists but cannot be read.
 */
export const readSavedPorts = Effect.fn("readSavedPorts")(function* (
  stateFile: string = STATE_FILE,
) {
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs.readFileString(stateFile).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("{}")),
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new PortStateError({
            operation: "readSavedPorts",
            reason: "ReadFailed",
            path: stateFile,
            errorCode,
            message: `Saved ports could not be read from ${stateFile} (${errorCode ?? "unknown error"}). Fix the file permissions or delete it, then retry.`,
            cause,
          }),
      ),
    ),
  );

  const parsed = parseJson(text);

  if (Result.isFailure(parsed) || !Predicate.isObject(parsed.success)) return {};

  return Object.fromEntries(
    Object.entries(parsed.success).filter((entry): entry is [string, number] =>
      Predicate.isNumber(entry[1]),
    ),
  );
});

const saveState = Effect.fnUntraced(function* (stateFile: string, ports: Ports) {
  const fs = yield* FileSystem.FileSystem;

  yield* fs.writeFileString(stateFile, `${JSON.stringify(ports, null, 2)}\n`).pipe(
    Effect.catchTag(
      "PlatformError",
      failWithErrno(
        ({ errorCode, cause }) =>
          new PortStateError({
            operation: "allocatePorts",
            reason: "WriteFailed",
            path: stateFile,
            errorCode,
            message: `Allocated ports could not be saved to ${stateFile} (${errorCode ?? "unknown error"}). Fix the file permissions and retry.`,
            cause,
          }),
      ),
    ),
  );
}, Effect.uninterruptible);

/**
 * Allocate free loopback ports for `requests`, reusing saved ports when free or else scanning from `preferredPort` through `preferredPort + 100` inclusive, and persist them to `.dev-ports.json`.
 *
 * @returns The allocated ports, `PortProbeError` when a port cannot be tested, `PortRangeExhaustedError` when a service finds no free port, or `PortStateError` when the saved ports cannot be read or written.
 */
export const allocatePorts = Effect.fn("allocatePorts")(function* (
  requests: readonly PortRequest[],
  stateFile: string = STATE_FILE,
) {
  const saved = yield* readSavedPorts(stateFile);
  const taken = new Set<number>();
  const ports: Record<string, number> = {};

  const claim = Effect.fnUntraced(function* (port: number) {
    if (taken.has(port) || !(yield* isPortFree(port))) return false;
    taken.add(port);

    return true;
  });

  for (const { name, preferredPort } of requests) {
    const savedPort = saved[name];

    if (savedPort !== undefined && (yield* claim(savedPort))) {
      ports[name] = savedPort;
      continue;
    }

    let port = preferredPort;

    while (!(yield* claim(port))) {
      port += 1;

      if (port > preferredPort + MAX_SCAN) {
        return yield* new PortRangeExhaustedError({
          operation: "allocatePorts",
          reason: "NoFreePort",
          service: name,
          firstPort: preferredPort,
          lastPort: port - 1,
          message: `No free port for ${name} in ${preferredPort}-${port - 1}. Stop other local servers and retry.`,
        });
      }
    }

    ports[name] = port;
  }

  yield* saveState(stateFile, { ...saved, ...ports });

  return ports;
});

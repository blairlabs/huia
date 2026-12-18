/// <reference types="node" />
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { isNumber, isRecord, parseJson } from "./json.ts";

const STATE_FILE = path.resolve(import.meta.dirname, "../../.dev-ports.json");
const MAX_SCAN = 100;

/** Named port allocation request with a preferred starting port. */
export type PortRequest = { name: string; preferredPort: number };

/** Readonly map from service names to allocated TCP port numbers. */
export type Ports = Readonly<Record<string, number>>;

function listens(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", (err: NodeJS.ErrnoException) => {
      resolve(err.code === "EADDRNOTAVAIL" || err.code === "EAFNOSUPPORT");
    });
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/** Return whether `port` can be exclusively bound on both `127.0.0.1` and `::1`, treating unsupported families as free. */
export async function isPortFree(port: number): Promise<boolean> {
  return (await listens(port, "127.0.0.1")) && (await listens(port, "::1"));
}

/** Read previously saved service ports from `.dev-ports.json`, returning `{}` when missing or invalid. */
export function readSavedPorts(): Record<string, number> {
  if (!existsSync(STATE_FILE)) return {};

  try {
    const parsed = parseJson(readFileSync(STATE_FILE, "utf8"));

    if (!isRecord(parsed)) return {};

    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, number] => isNumber(entry[1])),
    );
  } catch {
    return {};
  }
}

/** Allocate free loopback ports for `requests` (reusing saved ports when free or trying `preferredPort` through `preferredPort + 100` inclusive) and persist them to `.dev-ports.json`. */
export async function allocatePorts(requests: readonly PortRequest[]): Promise<Ports> {
  const saved = readSavedPorts();
  const taken = new Set<number>();
  const ports: Record<string, number> = {};

  const claim = async (port: number) => {
    if (taken.has(port) || !(await isPortFree(port))) return false;
    taken.add(port);

    return true;
  };

  for (const { name, preferredPort } of requests) {
    const savedPort = saved[name];

    if (savedPort !== undefined && (await claim(savedPort))) {
      ports[name] = savedPort;
      continue;
    }

    let port = preferredPort;

    while (!(await claim(port))) {
      port += 1;

      if (port > preferredPort + MAX_SCAN) {
        throw new Error(`No free port for ${name} in ${preferredPort}-${port}`);
      }
    }

    ports[name] = port;
  }

  writeFileSync(STATE_FILE, `${JSON.stringify({ ...saved, ...ports }, null, 2)}\n`);

  return ports;
}

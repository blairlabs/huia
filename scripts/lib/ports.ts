/// <reference types="node" />
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { isRecord, parseJson } from "./json.ts";

// Ports chosen for this checkout, reused on the next run while still free so
// URLs stay stable. Gitignored; deleting it just re-picks from the defaults.
const STATE_FILE = path.resolve(import.meta.dirname, "../../.dev-ports.json");
const MAX_SCAN = 100;

export type PortRequest = { name: string; preferredPort: number };
export type Ports = Readonly<Record<string, number>>;

function listens(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", (err: NodeJS.ErrnoException) => {
      // A host this machine lacks (IPv6 disabled) cannot conflict.
      resolve(err.code === "EADDRNOTAVAIL" || err.code === "EAFNOSUPPORT");
    });
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

// `localhost` may resolve to either loopback address, so both must be free.
export async function isPortFree(port: number): Promise<boolean> {
  return (await listens(port, "127.0.0.1")) && (await listens(port, "::1"));
}

/** Ports saved for this checkout by the last `pnpm dev`, by service name. */
export function readSavedPorts(): Record<string, number> {
  if (!existsSync(STATE_FILE)) return {};
  try {
    const parsed = parseJson(readFileSync(STATE_FILE, "utf8"));
    if (!isRecord(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, number] => {
        const [, port] = entry;
        return typeof port === "number";
      }),
    );
  } catch {
    return {};
  }
}

/**
 * Picks a free port per request: the one saved for this checkout, else the
 * preferred port, else the next free port above it.
 */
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

/// <reference types="node" />
// Where local services listen and the URLs scripts use to reach them. Browser
// origins use `localhost`; machine-to-machine calls use the IPv4 loopback so
// they never depend on how `localhost` resolves.

export const LOOPBACK_HOST = "127.0.0.1";

export function httpUrl(host: string, port: number): string {
  return `http://${host}:${port}`;
}

/** A user-facing URL on localhost. */
export function localUrl(port: number): string {
  return httpUrl("localhost", port);
}

/** A URL for the local Convex backend and emulators on this machine. */
export function loopbackUrl(port: number): string {
  return httpUrl(LOOPBACK_HOST, port);
}

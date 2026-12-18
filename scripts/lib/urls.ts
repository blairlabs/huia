/// <reference types="node" />

/** IPv4 loopback host address used by local emulators. */
export const LOOPBACK_HOST = "127.0.0.1";

/** Format an `http://host:port` base URL without a trailing slash. */
export function httpUrl(host: string, port: number): string {
  return `http://${host}:${port}`;
}

/** Format an `http://localhost:port` URL for browser-facing local services. */
export function localUrl(port: number): string {
  return httpUrl("localhost", port);
}

/** Format an `http://127.0.0.1:port` URL for IPv4 loopback service connections. */
export function loopbackUrl(port: number): string {
  return httpUrl(LOOPBACK_HOST, port);
}

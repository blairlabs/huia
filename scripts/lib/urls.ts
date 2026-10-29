/// <reference types="node" />

export const LOOPBACK_HOST = "127.0.0.1";

export function httpUrl(host: string, port: number): string {
  return `http://${host}:${port}`;
}

export function localUrl(port: number): string {
  return httpUrl("localhost", port);
}

export function loopbackUrl(port: number): string {
  return httpUrl(LOOPBACK_HOST, port);
}

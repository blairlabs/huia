/** What the server running Huia adds to a request: srvx does it on Bun, and `createWorkerHandler` on Cloudflare. */
export type HostedRequest = Request & {
  /** Address of the connected client, which TanStack Start's `getRequestIP` returns. */
  readonly ip?: string | undefined;
  /** Keeps the server running until `work` settles. */
  readonly waitUntil?: ((work: Promise<unknown>) => void) | undefined;
};

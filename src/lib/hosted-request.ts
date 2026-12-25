/** What the server running Huia adds to a request: `createWorkerHandler` does it on Cloudflare, and Vite in development. */
export type HostedRequest = Request & {
  /** Address of the connected client, which TanStack Start's `getRequestIP` returns. */
  readonly ip?: string | undefined;
  /** Keeps the server running until `work` settles. */
  readonly waitUntil?: ((work: Promise<unknown>) => void) | undefined;
};

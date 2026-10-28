// Pure URL parsing shared by the clients and servers that talk to a local
// emulator. No Convex or Node imports, so `convex/`, `src/`, and the scripts in
// `scripts/` can all use it.

export type EmulatorEndpoint = {
  host: string;
  /** The explicit port, or undefined when the URL leaves it to the scheme. */
  port: number | undefined;
  secure: boolean;
};

/** Parses an emulator base URL into the host/port/protocol shape SDKs take. */
export function parseEmulatorUrl(value: string | undefined): EmulatorEndpoint | undefined {
  if (!value) return undefined;
  const url = new URL(value);

  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : undefined,
    secure: url.protocol === "https:",
  };
}

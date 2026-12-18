/** Parsed connection details extracted from a local emulator URL. */
export type EmulatorEndpoint = {
  host: string;
  port: number | undefined;
  secure: boolean;
};

/** Parses an emulator URL string into an `EmulatorEndpoint`, returning `undefined` when `value` is empty or `undefined`. */
export function parseEmulatorUrl(value: string | undefined): EmulatorEndpoint | undefined {
  if (!value) return undefined;
  const url = new URL(value);

  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : undefined,
    secure: url.protocol === "https:",
  };
}

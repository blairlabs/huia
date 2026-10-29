export type EmulatorEndpoint = {
  host: string;
  port: number | undefined;
  secure: boolean;
};

export function parseEmulatorUrl(value: string | undefined): EmulatorEndpoint | undefined {
  if (!value) return undefined;
  const url = new URL(value);

  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : undefined,
    secure: url.protocol === "https:",
  };
}

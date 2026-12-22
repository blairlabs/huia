import type { Config } from "effect";

/** Returns the message for a `ConfigError`, which names the environment variable and what it accepts but not its value. */
export function configErrorMessage({ cause }: Config.ConfigError): string {
  return `An environment variable has a value that cannot be used. ${cause.message}\nFix it or unset it, then retry.`;
}

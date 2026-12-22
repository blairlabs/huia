import type { Config } from "effect";

/** Says which environment variable was refused and what it accepts, from a `ConfigError`. Only for variables that are not secret. */
export function configErrorMessage({ cause }: Config.ConfigError): string {
  return `${cause.message}\nFix the environment variable or unset it, then retry.`;
}

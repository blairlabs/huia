import { Option, Redacted } from "effect";
import { z } from "zod";
import { env } from "@/lib/env";
import { writeServerLog } from "@/lib/server-log";
import { shouldNeverHappen } from "@/shared/defects";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Warning for a public server started without `HUIA_AUTH_PROXY_SECRET`. */
export const MISSING_PROXY_SECRET =
  "HUIA_AUTH_PROXY_SECRET is not set, so every visitor shares one sign-in rate limit and Convex refuses every verification code request. Set it to AUTH_PROXY_SECRET from Convex.";

const INVALID_PROXY_SECRET =
  "HUIA_AUTH_PROXY_SECRET has characters an HTTP header name cannot carry, so auth requests cannot be forwarded to Convex. Set it and AUTH_PROXY_SECRET on Convex to the same letters-and-digits value, such as the output of openssl rand -hex 32.";

const HEADER_NAME_TOKEN = /^[\w!#$%&'*+.^`|~-]+$/u;

/** Reads a server variable from `process.env`, falling back to Vite env, treating an empty string as unset. */
export function readServerEnv(name: string): string | undefined {
  const fromVite = z
    .string()
    .optional()
    .safeParse(import.meta.env[name]);

  return process.env[name] || fromVite.data;
}

/** Checks whether `VITE_APP_URL` is an address other than loopback. */
export function servesPublicOrigin(): boolean {
  return !LOOPBACK_HOSTS.has(new URL(env.VITE_APP_URL).hostname);
}

function parseAuthProxySecret(): Option.Option<Redacted.Redacted> {
  const secret = readServerEnv("HUIA_AUTH_PROXY_SECRET");

  if (!secret) return Option.none();

  if (!HEADER_NAME_TOKEN.test(secret)) shouldNeverHappen(INVALID_PROXY_SECRET);

  return Option.some(Redacted.make(secret));
}

/**
 * `HUIA_AUTH_PROXY_SECRET`, parsed once when the module loads.
 *
 * @throws {Error} When the value has characters an HTTP header name cannot carry; the message names the variable and never the value.
 */
export const authProxySecret = parseAuthProxySecret();

/** Logs a warning when a public server has no `HUIA_AUTH_PROXY_SECRET`. Each web server calls it once, as it starts. */
export function warnMissingProxySecret(): void {
  if (Option.isNone(authProxySecret) && servesPublicOrigin()) {
    writeServerLog("warn", MISSING_PROXY_SECRET);
  }
}

import { convexBetterAuthReactStart } from "@convex-dev/better-auth/react-start";
import { z } from "zod";
import { atAppOrigin } from "@/lib/app-origin";
import { env } from "@/lib/env";

function readServerEnv(name: string): string | undefined {
  const fromVite: unknown = import.meta.env[name];

  return process.env[name] || z.string().optional().parse(fromVite);
}

function requireServerEnv(name: string): string {
  const value = readServerEnv(name);

  if (!value) throw new Error(`${name} is not set`);

  return value;
}

let auth: ReturnType<typeof convexBetterAuthReactStart> | undefined;
let checkedMissingProxySecret = false;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function proxySecret(): string | undefined {
  const secret = readServerEnv("HUIA_AUTH_PROXY_SECRET");

  if (secret || checkedMissingProxySecret) return secret;

  checkedMissingProxySecret = true;

  if (!LOOPBACK_HOSTS.has(new URL(env.VITE_APP_URL).hostname)) {
    console.warn(
      "HUIA_AUTH_PROXY_SECRET is not set, so every visitor shares one sign-in rate limit. Set it to AUTH_PROXY_SECRET from Convex.",
    );
  }

  return secret;
}

export function proxyAuthRequest(request: Request): Promise<Response> {
  auth ??= convexBetterAuthReactStart({
    convexUrl: env.VITE_CONVEX_URL,
    convexSiteUrl: requireServerEnv("VITE_CONVEX_SITE_URL"),
  });

  return auth.handler(atAppOrigin(request, env.VITE_APP_URL, proxySecret()));
}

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

export function proxyAuthRequest(request: Request): Promise<Response> {
  auth ??= convexBetterAuthReactStart({
    convexUrl: env.VITE_CONVEX_URL,
    convexSiteUrl: requireServerEnv("VITE_CONVEX_SITE_URL"),
  });

  return auth.handler(
    atAppOrigin(request, env.VITE_APP_URL, readServerEnv("HUIA_AUTH_PROXY_SECRET")),
  );
}

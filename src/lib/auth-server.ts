import { convexBetterAuthReactStart } from "@convex-dev/better-auth/react-start";
import { z } from "zod";
import { atAppOrigin } from "@/lib/app-origin";
import { env } from "@/lib/env";

function readServerEnv(name: string): string {
  const fromVite: unknown = import.meta.env[name];
  const value = process.env[name] || z.string().optional().parse(fromVite);

  if (!value) throw new Error(`${name} is not set`);

  return value;
}

let auth: ReturnType<typeof convexBetterAuthReactStart> | undefined;

export function proxyAuthRequest(request: Request): Promise<Response> {
  auth ??= convexBetterAuthReactStart({
    convexUrl: env.VITE_CONVEX_URL,
    convexSiteUrl: readServerEnv("VITE_CONVEX_SITE_URL"),
  });

  return auth.handler(atAppOrigin(request, env.VITE_APP_URL));
}

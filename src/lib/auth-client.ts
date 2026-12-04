import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { env } from "@/lib/env";

export const authClient = createAuthClient({
  baseURL: env.VITE_APP_URL,
  plugins: [convexClient(), oauthProviderClient()],
});

export async function signOut(): Promise<void> {
  await authClient.signOut();
  window.location.assign("/");
}

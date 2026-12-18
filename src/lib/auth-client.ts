import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { env } from "@/lib/env";

/** Browser Better Auth client configured for `VITE_APP_URL` with Convex and OAuth provider plugins. */
export const authClient = createAuthClient({
  baseURL: env.VITE_APP_URL,
  plugins: [convexClient(), oauthProviderClient()],
});

/** Signs out the current session via `authClient` and hard-navigates to `/`. */
export async function signOut(): Promise<void> {
  await authClient.signOut();
  window.location.assign("/");
}

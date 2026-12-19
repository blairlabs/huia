import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { Result } from "effect";
import { env } from "@/lib/env";
import { requestSignOut } from "@/lib/sign-out";
import type { SignOutError } from "@/lib/sign-out";

/** Browser Better Auth client configured for `VITE_APP_URL` with Convex and OAuth provider plugins. */
export const authClient = createAuthClient({
  baseURL: env.VITE_APP_URL,
  plugins: [convexClient(), oauthProviderClient()],
});

/** Signs out the current session via `authClient` and hard-navigates to `/` once the session has ended. */
export async function signOut(): Promise<Result.Result<void, SignOutError>> {
  const outcome = await requestSignOut(authClient);

  if (Result.isSuccess(outcome)) window.location.assign("/");

  return outcome;
}

import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { Result } from "effect";
import { fetchOrConnectionFailed } from "@/lib/connection";
import { env } from "@/lib/env";
import { requestSignOut } from "@/lib/sign-out";
import type { SignOutError } from "@/lib/sign-out";

const convexTokenRequests = new EventTarget();

/**
 * Calls `listener` whenever the browser is about to ask for a Convex token, which it does when it
 * has none for the current session or Convex refused the one it had. The new token may be for
 * somebody else.
 *
 * @returns A function that stops listening.
 */
export function onConvexTokenRequest(listener: () => void): () => void {
  convexTokenRequests.addEventListener("request", listener);

  return () => convexTokenRequests.removeEventListener("request", listener);
}

/** Browser Better Auth client configured for `VITE_APP_URL` with Convex and OAuth provider plugins; a request that cannot reach Huia rejects with `ConnectionFailed`. */
export const authClient = createAuthClient({
  baseURL: env.VITE_APP_URL,
  fetchOptions: {
    customFetchImpl: fetchOrConnectionFailed,
    onRequest: ({ url }) => {
      if (String(url).endsWith("/convex/token")) {
        convexTokenRequests.dispatchEvent(new Event("request"));
      }
    },
  },
  plugins: [convexClient(), oauthProviderClient()],
});

/** Signs out the current session via `authClient` and hard-navigates to `/` once the session has ended. */
export async function signOut(): Promise<Result.Result<void, SignOutError>> {
  const outcome = await requestSignOut(authClient);

  if (Result.isSuccess(outcome)) window.location.assign("/");

  return outcome;
}

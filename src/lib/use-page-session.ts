import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { convexTokenSessionId } from "@/lib/page-convex-token";
import type { PageConvexToken } from "@/lib/page-convex-token";

/**
 * Tells whether the browser is still in the session the page was rendered for. Until the browser's
 * own session has loaded, the page's session stands in for it. Once another tab has signed out or
 * switched account the page's session is over for good, even if the same person signs in again.
 */
export function useIsPageSession({ value: token }: PageConvexToken): boolean {
  const { data, isPending } = authClient.useSession();
  const [hasEnded, setHasEnded] = useState(false);

  const isPageSession =
    token !== undefined && (isPending || data?.session.id === convexTokenSessionId(token));

  if (!isPageSession && !hasEnded) setHasEnded(true);

  return isPageSession && !hasEnded;
}

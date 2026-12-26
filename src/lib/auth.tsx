import { useEffect } from "react";
import type { ReactNode } from "react";
import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { useRouteContext } from "@tanstack/react-router";
import { useConvexAuth, useMutation } from "convex/react";
import { Redacted } from "effect";
import { api } from "@/convex/_generated/api";
import { authClient } from "@/lib/auth-client";
import { convex } from "@/lib/convex";
import { reloadPageWhenRestored } from "@/lib/restored-page";

/**
 * Provides Convex Better Auth context and ensures authenticated users have a corresponding `users`
 * record. A dashboard page's server render streams its Convex token, which authenticates the Convex
 * client straight after hydration instead of after a session request and a token request.
 */
export function AppAuthProvider({ children }: { children: ReactNode }) {
  const initialToken = useRouteContext({
    from: "__root__",
    select: (context) => context.pageConvexToken.value,
  });

  return (
    <ConvexBetterAuthProvider
      client={convex}
      authClient={authClient}
      initialToken={initialToken && Redacted.value(initialToken)}
    >
      <EnsureUser>{children}</EnsureUser>
    </ConvexBetterAuthProvider>
  );
}

function EnsureUser({ children }: { children: ReactNode }): ReactNode {
  const { isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);

  useEffect(() => {
    if (!isAuthenticated) return;

    void ensureCurrent();
    reloadPageWhenRestored();
  }, [isAuthenticated, ensureCurrent]);

  return children;
}

import { useEffect } from "react";
import type { ReactNode } from "react";
import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import type { QueryClient } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { useConvexAuth, useMutation } from "convex/react";
import { Redacted } from "effect";
import { api } from "@/convex/_generated/api";
import { authClient } from "@/lib/auth-client";
import { convex } from "@/lib/convex";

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
      <SignedInSession>{children}</SignedInSession>
    </ConvexBetterAuthProvider>
  );
}

/**
 * Removes every Convex result that no mounted component is reading. Naming none of them means a new
 * query needs no entry here. Those still being read are left alone: they are public, because the
 * screens that ask for a person's data unmount whenever Convex is not signed in.
 */
function removeUnusedConvexResults(queryClient: QueryClient) {
  queryClient.removeQueries({
    type: "inactive",
    predicate: ({ queryKey }) => queryKey[0] === "convexQuery" || queryKey[0] === "convexAction",
  });
}

/**
 * Starts and ends what belongs to one signed-in session. Convex stays signed in while the session
 * is refetched or its token renewed, and signs out when the session ends or becomes another one. The
 * effect's cleanup runs then, after the previous person's screens have unmounted and before Convex
 * can sign the next person in.
 */
function SignedInSession({ children }: { children: ReactNode }): ReactNode {
  const { isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);

  const queryClient = useRouteContext({
    from: "__root__",
    select: (context) => context.queryClient,
  });

  useEffect(() => {
    if (!isAuthenticated) return;

    void ensureCurrent();

    return () => removeUnusedConvexResults(queryClient);
  }, [isAuthenticated, ensureCurrent, queryClient]);

  return children;
}

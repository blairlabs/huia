import { useEffect } from "react";
import type { ReactNode } from "react";
import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { authClient } from "@/lib/auth-client";
import { convex } from "@/lib/convex";

/** Provides Convex Better Auth context and ensures authenticated users have a corresponding `users` record. */
export function AppAuthProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexBetterAuthProvider client={convex} authClient={authClient}>
      <EnsureUser>{children}</EnsureUser>
    </ConvexBetterAuthProvider>
  );
}

function EnsureUser({ children }: { children: ReactNode }): ReactNode {
  const { isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);

  useEffect(() => {
    if (isAuthenticated) void ensureCurrent();
  }, [isAuthenticated, ensureCurrent]);

  return children;
}

import { useCallback, useEffect, useMemo } from "react";
import { AuthKitProvider, useAuth as useWorkosAuth } from "@workos-inc/authkit-react";
import { ConvexProviderWithAuth, useConvexAuth, useMutation } from "convex/react";
import type { ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { convex } from "./convex";
import { appUrl, env } from "./env";

function useConvexAuthFromWorkos() {
  const { user, isLoading, getAccessToken } = useWorkosAuth();

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      try {
        return await getAccessToken({ forceRefresh: forceRefreshToken });
      } catch {
        return null;
      }
    },
    [getAccessToken],
  );

  return useMemo(
    () => ({
      isLoading,
      isAuthenticated: !isLoading && user !== null && user !== undefined,
      fetchAccessToken,
    }),
    [isLoading, user, fetchAccessToken],
  );
}

function EnsureUser({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const { user } = useWorkosAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  useEffect(() => {
    if (isAuthenticated && user) {
      void ensureCurrent({
        email: user.email ?? undefined,
        firstName: user.firstName ?? undefined,
        lastName: user.lastName ?? undefined,
        profilePictureUrl: user.profilePictureUrl ?? undefined,
      });
    }
  }, [isAuthenticated, user, ensureCurrent]);
  return <>{children}</>;
}

export function AppAuthProvider({ children }: { children: ReactNode }) {
  return (
    <AuthKitProvider
      // Without a client id AuthKit logs a rejection and never finishes
      // loading, so sign-in is unavailable but public pages still work.
      clientId={env.VITE_WORKOS_CLIENT_ID ?? ""}
      redirectUri={`${appUrl}/auth/callback`}
    >
      <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromWorkos}>
        <EnsureUser>{children}</EnsureUser>
      </ConvexProviderWithAuth>
    </AuthKitProvider>
  );
}

export { useWorkosAuth as useAuth };

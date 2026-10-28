import { useCallback, useEffect, useMemo } from "react";
import { AuthKitProvider, useAuth as useWorkosAuth } from "@workos-inc/authkit-react";
import { ConvexProviderWithAuth, useConvexAuth, useMutation } from "convex/react";
import type { ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { parseEmulatorUrl } from "@/convex/lib/emulatorUrl";
import { convex } from "./convex";
import { env } from "./env";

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

// Only a dev build may talk to WorkOS Emulate, whatever a deployed build's
// environment holds. `pnpm dev` supplies the URL on a local backend.
const emulator = import.meta.env.DEV ? parseEmulatorUrl(env.VITE_WORKOS_EMULATOR_URL) : undefined;

/** True when AuthKit talks to WorkOS Emulate (`pnpm dev` on a local backend). */
export const usesWorkosEmulator = emulator !== undefined;

// The emulator has no dashboard-configured sign-out redirect, so it needs an
// explicit one; real WorkOS uses the dashboard default.
export const signOutReturnTo = usesWorkosEmulator ? `${env.VITE_APP_URL}/home` : undefined;

const emulatorHost = emulator && {
  apiHostname: emulator.host,
  port: emulator.port,
  https: emulator.secure,
};

export function AppAuthProvider({ children }: { children: ReactNode }) {
  return (
    <AuthKitProvider
      clientId={env.VITE_WORKOS_CLIENT_ID}
      redirectUri={`${env.VITE_APP_URL}/auth/callback`}
      {...emulatorHost}
    >
      <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromWorkos}>
        <EnsureUser>{children}</EnsureUser>
      </ConvexProviderWithAuth>
    </AuthKitProvider>
  );
}

export { useWorkosAuth as useAuth };

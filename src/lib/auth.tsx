import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { ConvexProviderWithAuth, useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { convex } from "./convex";
import { env } from "./env";
import {
  beginSignIn,
  completeSignIn,
  findAuthConfig,
  readSession,
  refreshSession,
  writeSession,
  type RefreshResult,
  type Session,
} from "@/features/auth/oidc";

type AuthContextValue = {
  isLoading: boolean;
  isAuthenticated: boolean;
  signIn: () => Promise<void>;
  signOut: () => void;
  completeSignIn: (code: string, state: string) => Promise<void>;
  getToken: (forceRefresh: boolean) => Promise<string | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

export function AppAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const refreshInFlight = useRef<Promise<RefreshResult> | null>(null);
  const currentSession = useRef<Session | null>(null);
  const sessionEpoch = useRef(0);
  const config = useMemo(() => findAuthConfig(), []);

  /* eslint-disable react/set-state-in-effect, react-you-might-not-need-an-effect/no-initialize-state -- Browser-only storage cannot be read during render without a hydration mismatch. */
  useEffect(() => {
    const stored = readSession();
    currentSession.current = stored;
    setSession(stored);
    setReady(true);
  }, []);
  /* eslint-enable react/set-state-in-effect, react-you-might-not-need-an-effect/no-initialize-state */

  const getToken = useCallback(
    async (forceRefresh: boolean): Promise<string | null> => {
      const published = currentSession.current;

      if (!published) return null;

      if (!config) return null;
      const stillValid = published.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now();
      const expired = published.expiresAt <= Date.now();

      if (!forceRefresh && stillValid) return published.idToken;
      const epoch = sessionEpoch.current;

      if (!refreshInFlight.current) {
        const run = refreshSession(config, published).then((result) => {
          if (refreshInFlight.current === run) refreshInFlight.current = null;

          if (epoch !== sessionEpoch.current) return result;

          if (currentSession.current !== published) return result;

          if (result.status === "refreshed") {
            writeSession(result.session);
            currentSession.current = result.session;
            setSession(result.session);
          } else if (result.status === "rejected") {
            writeSession(null);
            currentSession.current = null;
            setSession(null);
          } else if (result.reason === "no_refresh_token" && expired) {
            writeSession(null);
            currentSession.current = null;
            setSession(null);
          }

          return result;
        });

        refreshInFlight.current = run;
      }

      const result = await refreshInFlight.current;

      if (epoch !== sessionEpoch.current) return null;

      if (result.status === "refreshed") return result.session.idToken;

      if (result.status === "unavailable" && !expired) return published.idToken;

      return null;
    },
    [config],
  );

  const signIn = useCallback(async () => {
    if (!config) {
      throw new Error(
        "Sign-in is not configured. Set VITE_AUTHENTIK_ISSUER and VITE_AUTHENTIK_CLIENT_ID.",
      );
    }

    await beginSignIn(config, `${env.VITE_APP_URL}/auth/callback`);
  }, [config]);

  const replaceSession = useCallback((next: Session | null) => {
    sessionEpoch.current += 1;
    refreshInFlight.current = null;
    writeSession(next);
    currentSession.current = next;
    setSession(next);
  }, []);

  const signOut = useCallback(() => {
    replaceSession(null);
  }, [replaceSession]);

  const complete = useCallback(
    async (code: string, state: string) => {
      if (!config) throw new Error("Sign-in is not configured");
      const next = await completeSignIn(config, code, state);
      replaceSession(next);
    },
    [config, replaceSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading: !ready,
      isAuthenticated: session !== null,
      signIn,
      signOut,
      completeSignIn: complete,
      getToken,
    }),
    [ready, session, signIn, signOut, complete, getToken],
  );

  /* eslint-disable react/hooks -- The provider needs the hook function, not its result. */
  return (
    <AuthContext.Provider value={value}>
      <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromOidc}>
        <EnsureUser>{children}</EnsureUser>
      </ConvexProviderWithAuth>
    </AuthContext.Provider>
  );
  /* eslint-enable react/hooks */
}

function useConvexAuthFromOidc() {
  const { isLoading, isAuthenticated, getToken } = useAuth();

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      try {
        return await getToken(forceRefreshToken);
      } catch {
        return null;
      }
    },
    [getToken],
  );

  return useMemo(
    () => ({
      isLoading,
      isAuthenticated,
      fetchAccessToken,
    }),
    [isLoading, isAuthenticated, fetchAccessToken],
  );
}

function EnsureUser({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useConvexAuth();
  const ensureCurrent = useMutation(api.users.ensureCurrent);
  useEffect(() => {
    if (isAuthenticated) void ensureCurrent();
  }, [isAuthenticated, ensureCurrent]);

  return <>{children}</>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);

  if (!value) throw new Error("useAuth must be used inside AppAuthProvider");

  return value;
}

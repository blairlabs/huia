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
} from "./oidc";

type AuthContextValue = {
  /** True until the stored session has been read. */
  isLoading: boolean;
  isAuthenticated: boolean;
  signIn: () => Promise<void>;
  signOut: () => void;
  /** Exchanges the callback's code, then stores the session. */
  completeSignIn: (code: string, state: string) => Promise<void>;
  /** A valid ID token, refreshing it when needed. Null when signed out. */
  getToken: (forceRefresh: boolean) => Promise<string | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

export function AppAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const refreshInFlight = useRef<Promise<RefreshResult> | null>(null);
  // The session this provider currently publishes. `session` is only the
  // snapshot a closure captured, so a stale closure compares against this ref
  // before it starts or finishes work on its own session.
  const currentSession = useRef<Session | null>(null);
  // Bumped when the session is replaced or cleared, so a refresh that finishes
  // afterwards cannot write its old result back.
  const sessionEpoch = useRef(0);
  const config = useMemo(() => findAuthConfig(), []);

  // The session lives in browser-only localStorage; reading it after mount avoids
  // a server/client hydration mismatch.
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
      // Read the published session, not this closure's snapshot: a refresh
      // replaces the session before React re-renders, and a sign-out or a
      // different sign-in can leave this closure behind.
      const published = currentSession.current;

      if (!published) return null;

      if (!config) return null;
      const stillValid = published.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now();
      // The refresh margin is a prompt to renew early, not proof the token is
      // rejected: keep using it until it actually expires.
      const expired = published.expiresAt <= Date.now();

      if (!forceRefresh && stillValid) return published.idToken;
      const epoch = sessionEpoch.current;

      // Collapse concurrent refreshes (Convex can ask from several queries).
      if (!refreshInFlight.current) {
        const run = refreshSession(config, published).then((result) => {
          if (refreshInFlight.current === run) refreshInFlight.current = null;

          // A sign-out or a different sign-in replaced this published while the
          // refresh was in flight; never write the old result back.
          if (epoch !== sessionEpoch.current) return result;

          if (currentSession.current !== published) return result;

          if (result.status === "refreshed") {
            writeSession(result.session);
            currentSession.current = result.session;
            setSession(result.session);
          } else if (result.status === "rejected") {
            // The refresh token is dead; signing in again is the only fix.
            writeSession(null);
            currentSession.current = null;
            setSession(null);
          } else if (result.reason === "no_refresh_token" && expired) {
            // Without a refresh token an expired published can never recover.
            writeSession(null);
            currentSession.current = null;
            setSession(null);
          }

          // A transient failure keeps the stored published so a later attempt can
          // succeed instead of signing the person out.
          return result;
        });

        refreshInFlight.current = run;
      }

      const result = await refreshInFlight.current;

      if (epoch !== sessionEpoch.current) return null;

      if (result.status === "refreshed") return result.session.idToken;

      // A transient failure must not discard a token Convex would still accept.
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

  // Replacing the session invalidates any refresh that is already running.
  // Publish the new value in the ref synchronously so a closure that is waiting
  // on its own refresh sees the change before it can write.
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
      // A different person may have signed in; invalidate any old refresh.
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

  // ConvexProviderWithAuth takes the auth hook itself as a prop.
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

  // Keep this callback stable across token refreshes. Convex re-authenticates,
  // with a forced refresh, whenever it changes, so depending on the session
  // would refresh in a loop.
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

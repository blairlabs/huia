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
import { convex } from "@/lib/convex";
import { env } from "@/lib/env";
import {
  beginSignIn,
  completeSignIn,
  findAuthConfig,
  readSession,
  refreshSession,
  writeSession,
  type RefreshResult,
} from "@/features/auth/oidc";
import {
  initialAuthSessionState,
  sessionOf,
  transitionAuthSession,
  type AuthSessionEvent,
  type AuthSessionState,
} from "@/features/auth/session-state";

type AuthContextValue = {
  isLoading: boolean;
  isAuthenticated: boolean;
  signIn: () => Promise<void>;
  signOut: () => void;
  completeSignIn: (code: string, state: string) => Promise<void>;
  getToken: (forceRefresh: boolean) => Promise<string | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const AuthSessionContext = createContext<AuthSessionState | null>(null);

const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

export function AppAuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthSessionState>(initialAuthSessionState);
  const stateRef = useRef<AuthSessionState>(initialAuthSessionState);
  const refreshInFlight = useRef<Promise<RefreshResult> | null>(null);
  const config = useMemo(() => findAuthConfig(), []);

  const dispatch = useCallback((event: AuthSessionEvent): boolean => {
    const current = stateRef.current;
    const next = transitionAuthSession(current, event);

    if (next === current) return false;

    stateRef.current = next;
    setState(next);

    return true;
  }, []);

  useEffect(() => {
    dispatch({ type: "session-restored", session: readSession() });
  }, [dispatch]);

  const getToken = useCallback(
    async (forceRefresh: boolean): Promise<string | null> => {
      const current = stateRef.current;
      const published = sessionOf(current);

      if (!published) return null;

      if (!config) return null;
      const stillValid = published.expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now();
      const expired = published.expiresAt <= Date.now();

      if (!forceRefresh && stillValid) return published.idToken;
      const epoch = current.epoch;

      if (!refreshInFlight.current) {
        dispatch({ type: "refresh-started", epoch });

        const run = refreshSession(config, published).then((result) => {
          if (refreshInFlight.current === run) refreshInFlight.current = null;

          if (epoch !== stateRef.current.epoch) return result;

          switch (result.status) {
            case "refreshed":
              if (dispatch({ type: "refresh-succeeded", epoch, session: result.session })) {
                writeSession(result.session);
              }

              break;
            case "rejected":
              if (dispatch({ type: "refresh-rejected", epoch })) writeSession(null);

              break;
            case "unavailable":
              if (
                dispatch({ type: "refresh-unavailable", epoch, reason: result.reason, expired }) &&
                result.reason === "no_refresh_token" &&
                expired
              ) {
                writeSession(null);
              }

              break;
          }

          return result;
        });

        refreshInFlight.current = run;
      }

      const result = await refreshInFlight.current;

      if (epoch !== stateRef.current.epoch) return null;

      if (result.status === "refreshed") return result.session.idToken;

      if (result.status === "unavailable" && !expired) return published.idToken;

      return null;
    },
    [config, dispatch],
  );

  const signIn = useCallback(async () => {
    if (!config) {
      throw new Error(
        "Sign-in is not configured. Set VITE_AUTHENTIK_ISSUER and VITE_AUTHENTIK_CLIENT_ID.",
      );
    }

    await beginSignIn(config, `${env.VITE_APP_URL}/auth/callback`);
    dispatch({ type: "sign-in-started" });
  }, [config, dispatch]);

  const signOut = useCallback(() => {
    refreshInFlight.current = null;
    writeSession(null);
    dispatch({ type: "signed-out" });
  }, [dispatch]);

  const complete = useCallback(
    async (code: string, returnedState: string) => {
      if (!config) throw new Error("Sign-in is not configured");

      if (!dispatch({ type: "callback-started" })) return;

      try {
        const next = await completeSignIn(config, code, returnedState);

        refreshInFlight.current = null;
        writeSession(next);
        dispatch({ type: "callback-succeeded", session: next });
      } catch (cause: unknown) {
        dispatch({
          type: "callback-failed",
          message: cause instanceof Error ? cause.message : "Sign-in failed.",
        });
        throw cause;
      }
    },
    [config, dispatch],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading: state.kind === "booting",
      isAuthenticated: sessionOf(state) !== null,
      signIn,
      signOut,
      completeSignIn: complete,
      getToken,
    }),
    [state, signIn, signOut, complete, getToken],
  );

  /* eslint-disable react/hooks -- The provider needs the hook function, not its result. */
  return (
    <AuthContext.Provider value={value}>
      <AuthSessionContext.Provider value={state}>
        <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromOidc}>
          <EnsureUser>{children}</EnsureUser>
        </ConvexProviderWithAuth>
      </AuthSessionContext.Provider>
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

export function useAuthSessionState(): AuthSessionState {
  const value = useContext(AuthSessionContext);

  if (!value) throw new Error("useAuthSessionState must be used inside AppAuthProvider");

  return value;
}

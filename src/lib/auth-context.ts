import { createContext, useContext } from "react";
import type { AuthSessionState } from "@/features/auth/session-state";

export type AuthContextValue = {
  isLoading: boolean;
  isAuthenticated: boolean;
  signIn: () => Promise<void>;
  signOut: () => void;
  completeSignIn: (code: string, state: string) => Promise<void>;
  getToken: (forceRefresh: boolean) => Promise<string | null>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);
export const AuthSessionContext = createContext<AuthSessionState | null>(null);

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

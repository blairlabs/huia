import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { CenteredMessage } from "@/components/primitives";

/** Client-side convenience guard; Convex re-checks auth server-side. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { isLoading, user } = useAuth();
  if (isLoading) return <CenteredMessage className="min-h-svh">Loading…</CenteredMessage>;
  if (!user) return <Navigate to="/login" />;
  return <>{children}</>;
}

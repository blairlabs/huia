import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";

/** Client-side convenience guard; Convex re-checks auth server-side. */
export function RequireAuth({
  children,
  fallback = null,
}: {
  children: ReactNode;
  /** Shown while the auth session resolves. Prefer a skeleton over a blank screen. */
  fallback?: ReactNode;
}) {
  const { isLoading, user } = useAuth();
  if (isLoading) return <>{fallback}</>;
  if (!user) return <Navigate to="/login" />;
  return <>{children}</>;
}

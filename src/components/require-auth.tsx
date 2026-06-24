import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";

export function RequireAuth({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { isLoading, user } = useAuth();
  if (isLoading) return <>{fallback}</>;
  if (!user) return <Navigate to="/login" />;
  return <>{children}</>;
}

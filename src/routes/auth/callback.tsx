import { Navigate, createFileRoute } from "@tanstack/react-router";
import { CenteredMessage } from "@/components/primitives";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/auth/callback")({ component: Callback });

/**
 * The AuthKit provider exchanges the redirect code automatically; once a user
 * session is established we forward into the dashboard.
 */
function Callback() {
  const { isLoading, user } = useAuth();
  if (!isLoading && user) return <Navigate to="/dashboard" />;
  return <CenteredMessage className="min-h-svh">Signing you in…</CenteredMessage>;
}

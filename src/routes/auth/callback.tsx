import { Navigate, createFileRoute } from "@tanstack/react-router";
import { CenteredMessage } from "@/components/primitives";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/auth/callback")({ component: Callback });

/**
 * AuthKit exchanges the redirect code in the provider. Once the browser
 * session is ready, continue into the authenticated app.
 */
function Callback() {
  const { isLoading, user } = useAuth();
  if (!isLoading && user) return <Navigate to="/dashboard" />;
  return <CenteredMessage className="min-h-svh">Signing you in...</CenteredMessage>;
}

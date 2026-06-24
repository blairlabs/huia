import { Navigate, createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { CenteredMessage } from "@/components/primitives";

export const Route = createFileRoute("/")({ component: Index });

function Index() {
  const { isLoading, user } = useAuth();
  if (isLoading) return <CenteredMessage className="min-h-svh">Loading…</CenteredMessage>;
  return <Navigate to={user ? "/dashboard" : "/home"} />;
}

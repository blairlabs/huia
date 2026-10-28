import { Navigate, createFileRoute } from "@tanstack/react-router";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/auth/callback")({ component: Callback });

function Callback() {
  const { isLoading, user } = useAuth();
  if (isLoading) return <Splash />;
  // A failed or cancelled sign-in returns here without a session.
  return <Navigate to={user ? "/dashboard" : "/login"} />;
}

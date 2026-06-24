import { Navigate, createFileRoute } from "@tanstack/react-router";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/auth/callback")({ component: Callback });

function Callback() {
  const { isLoading, user } = useAuth();
  if (!isLoading && user) return <Navigate to="/dashboard" />;
  return <Splash />;
}

import { Navigate, createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { Splash } from "@/components/splash";

export const Route = createFileRoute("/")({ component: Index });

function Index() {
  const { isLoading, user } = useAuth();
  if (isLoading) return <Splash />;
  const to = user ? "/dashboard" : "/home";
  return <Navigate to={to} />;
}

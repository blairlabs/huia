import { createFileRoute } from "@tanstack/react-router";
import { AuthScreen } from "@/components/auth-screen";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_auth/login")({ component: Login });

function Login() {
  const { signIn } = useAuth();
  return (
    <AuthScreen
      title="Welcome back"
      description="Log in to manage your organisations and events."
      action={() => signIn()}
      actionLabel="Continue with WorkOS"
    />
  );
}

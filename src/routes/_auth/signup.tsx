import { createFileRoute } from "@tanstack/react-router";
import { AuthScreen } from "@/components/auth-screen";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_auth/signup")({ component: Signup });

function Signup() {
  const { signUp } = useAuth();
  return (
    <AuthScreen
      title="Create your account"
      description="Sign up to create an organisation and start running events."
      action={() => signUp()}
      actionLabel="Sign up with WorkOS"
    />
  );
}

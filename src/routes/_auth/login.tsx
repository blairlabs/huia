import { createFileRoute } from "@tanstack/react-router";
import { AuthScreen } from "@/features/auth/auth-screen";
import { useAuth } from "@/lib/auth-context";
import { toastError } from "@/lib/toast";

export const Route = createFileRoute("/_auth/login")({ component: Login });

function Login() {
  const { signIn } = useAuth();

  return (
    <AuthScreen
      title="Sign in"
      description="Use your organisation account to manage events."
      action={() => {
        void signIn().catch((cause: unknown) => toastError(cause, "Could not sign in"));
      }}
      actionLabel="Continue"
    />
  );
}

import { Navigate, createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { Muted, PageTitle, Stack } from "@/components/primitives";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/login")({ component: Login });

function Login() {
  const { isLoading, user, signIn } = useAuth();
  if (isLoading) return <Splash />;
  if (user) return <Navigate to="/dashboard" />;

  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <Stack gap={6} className="w-full max-w-sm text-center">
        <Brand to="/home" className="justify-center" />
        <Stack gap={1}>
          <PageTitle>Welcome back</PageTitle>
          <Muted>Log in to manage your organisations and events.</Muted>
        </Stack>
        <Button size="lg" onClick={() => signIn()}>
          Continue with WorkOS
        </Button>
      </Stack>
    </div>
  );
}

import { Navigate, createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_auth/login")({ component: Login });

function Login() {
  const { isLoading, user, signIn } = useAuth();
  if (isLoading) return <Splash />;
  if (user) return <Navigate to="/dashboard" />;

  return (
    <Stack gap={6} className="w-full max-w-sm text-center">
      <Brand to="/home" className="justify-center" />
      <Stack gap={1}>
        <Text variant="title">Welcome back</Text>
        <Text variant="muted">Log in to manage your organisations and events.</Text>
      </Stack>
      <Button size="lg" onClick={() => signIn()}>
        Continue with WorkOS
      </Button>
    </Stack>
  );
}

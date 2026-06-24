import { Navigate, createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_auth/signup")({ component: Signup });

function Signup() {
  const { isLoading, user, signUp } = useAuth();
  if (isLoading) return <Splash />;
  if (user) return <Navigate to="/dashboard" />;

  return (
    <Container size="sm" className="text-center">
      <Stack gap={6}>
        <Brand to="/home" className="justify-center" />
        <Stack gap={1}>
          <Text variant="title">Create your account</Text>
          <Text variant="muted">Sign up to create an organisation and start running events.</Text>
        </Stack>
        <Button size="lg" onClick={() => signUp()}>
          Sign up with WorkOS
        </Button>
      </Stack>
    </Container>
  );
}

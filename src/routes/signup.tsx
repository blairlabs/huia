import { Navigate, createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { CenteredMessage, Muted, PageTitle, Stack } from "@/components/primitives";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/signup")({ component: Signup });

function Signup() {
  const { isLoading, user, signUp } = useAuth();
  if (isLoading) return <CenteredMessage className="min-h-svh">Loading…</CenteredMessage>;
  if (user) return <Navigate to="/dashboard" />;

  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <Stack gap={6} className="w-full max-w-sm text-center">
        <Brand to="/home" className="justify-center" />
        <Stack gap={1}>
          <PageTitle>Create your account</PageTitle>
          <Muted>Sign up to create an organisation and start running events.</Muted>
        </Stack>
        <Button size="lg" onClick={() => signUp()}>
          Sign up with WorkOS
        </Button>
      </Stack>
    </div>
  );
}

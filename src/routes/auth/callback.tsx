import { useEffect } from "react";
import { Navigate, createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { Splash } from "@/components/splash";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { useAuth, useAuthSessionState } from "@/lib/auth-context";
import { NOINDEX_META } from "@/lib/seo";

const searchSchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export const Route = createFileRoute("/auth/callback")({
  validateSearch: searchSchema,
  head: () => ({ meta: [NOINDEX_META] }),
  component: Callback,
});

function Callback() {
  const { completeSignIn, isLoading, isAuthenticated } = useAuth();
  const authState = useAuthSessionState();
  const { code, state, error, error_description } = Route.useSearch();
  const missingParams = !code || !state;

  const failure =
    (missingParams ? (error_description ?? error ?? "Sign-in was cancelled.") : null) ??
    (authState.kind === "rejected" ? authState.message : null);

  useEffect(() => {
    if (isLoading || !code || !state) return;

    void completeSignIn(code, state).catch(() => undefined);
  }, [isLoading, code, state, completeSignIn]);

  if (failure) {
    return (
      <Container size="sm">
        <Stack gap={4}>
          <Stack gap={1}>
            <Text variant="title">Could not sign you in</Text>
            <Text variant="muted">{failure}</Text>
          </Stack>
          <Button className="w-fit" render={<Link to="/login" />}>
            Try again
          </Button>
        </Stack>
      </Container>
    );
  }

  if (isLoading || !isAuthenticated) return <Splash />;

  return <Navigate to="/dashboard" />;
}

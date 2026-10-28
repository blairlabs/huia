import { useEffect, useRef, useState } from "react";
import { Navigate, createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { Splash } from "@/components/splash";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";

const searchSchema = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export const Route = createFileRoute("/auth/callback")({
  validateSearch: searchSchema,
  component: Callback,
});

function Callback() {
  const { completeSignIn, isLoading, isAuthenticated } = useAuth();
  const { code, state, error, error_description } = Route.useSearch();
  const [failure, setFailure] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    // React may run effects twice in development; the code is single-use.
    if (started.current) return;
    started.current = true;
    if (!code || !state) {
      setFailure(error_description ?? error ?? "Sign-in was cancelled.");
      return;
    }
    void completeSignIn(code, state).catch((err: unknown) => {
      setFailure(err instanceof Error ? err.message : "Sign-in failed.");
    });
  }, [code, state, error, error_description, completeSignIn]);

  if (failure) {
    return (
      <Container size="sm">
        <Stack gap={4}>
          <Stack gap={1}>
            <Text variant="title">Could not sign you in</Text>
            <Text variant="muted">{failure}</Text>
          </Stack>
          <Link to="/login" className={cn(buttonVariants(), "w-fit")}>
            Try again
          </Link>
        </Stack>
      </Container>
    );
  }

  if (isLoading || !isAuthenticated) return <Splash />;
  return <Navigate to="/dashboard" />;
}

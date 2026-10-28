import { Navigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { Container, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Splash } from "@/components/splash";
import { useAuth } from "@/lib/auth";

/**
 * Shared layout for the sign-in route: brand, heading, copy, and a single
 * action button. Redirects signed-in people to the dashboard.
 */
export function AuthScreen({
  title,
  description,
  action,
  actionLabel,
}: {
  title: string;
  description: string;
  action: () => void;
  actionLabel: string;
}) {
  const { isLoading, isAuthenticated } = useAuth();

  if (isLoading) return <Splash />;

  if (isAuthenticated) return <Navigate to="/dashboard" />;

  return (
    <Container size="sm" className="text-center">
      <Stack gap={6}>
        <Brand to="/" className="justify-center" />
        <Stack gap={1}>
          <Text variant="title">{title}</Text>
          <Text variant="muted">{description}</Text>
        </Stack>
        <Button size="lg" onClick={action}>
          {actionLabel}
        </Button>
      </Stack>
    </Container>
  );
}

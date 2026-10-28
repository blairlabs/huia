import { Brand } from "@/components/brand";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { ProfileCard } from "@/components/account/profile-card";
import { useAuth } from "@/lib/auth";

/**
 * Shown to someone who has signed in but whose access an admin has not granted
 * yet. They can still edit their profile and sign out.
 */
export function NoAccess() {
  const { signOut } = useAuth();

  return (
    <div className="min-h-svh">
      <Container size="2xl">
        <Brand to="/" className="mb-10" />
        <Stack gap={6}>
          <Stack gap={2}>
            <Text variant="title">Waiting for access</Text>
            <Text variant="muted">
              An admin has to grant you access before you can help run the organisation&apos;s
              events.
            </Text>
          </Stack>
          <ProfileCard />
          <Row>
            <Button variant="outline" onClick={signOut}>
              Sign out
            </Button>
          </Row>
        </Stack>
      </Container>
    </div>
  );
}

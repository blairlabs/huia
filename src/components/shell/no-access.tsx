import { Brand } from "@/components/brand";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { AutoSaveProvider } from "@/components/settings/auto-save";
import { ProfileSection } from "@/features/account/account-settings";
import { currentUserQuery } from "@/lib/convex-queries";
import { useAuth } from "@/lib/auth-context";

export function NoAccess() {
  const { signOut } = useAuth();
  const { data: user } = useQuery(currentUserQuery());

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
          {user ? (
            <AutoSaveProvider>
              <ProfileSection user={user} />
            </AutoSaveProvider>
          ) : null}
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

import { Brand } from "@/components/brand";
import { Container, Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import { ConnectedAppsSection } from "@/features/account/connected-apps-section";
import { AutoSaveProvider } from "@/components/settings/auto-save";
import { ProfileSection } from "@/features/account/account-settings";
import { replayShellEntrance } from "@/components/shell/shell-entered";
import { currentUserQuery } from "@/lib/convex-queries";
import { browserTimeZone } from "@/lib/format";
import { signOut } from "@/lib/auth-client";

/** Full-page view shown to a signed-in user without an active Membership, allowing profile edits, Connected app management, and sign-out. */
export function NoAccess() {
  const { data: user } = useQuery(currentUserQuery());
  const { data: connectedApps } = useQuery(convexQuery(api.oauthGrants.listMine, {}));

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
          {connectedApps?.length ? <ConnectedAppsSection timeZone={browserTimeZone()} /> : null}
          <Row>
            <Button
              variant="outline"
              onClick={() => {
                replayShellEntrance();
                void signOut();
              }}
            >
              Sign out
            </Button>
          </Row>
        </Stack>
      </Container>
    </div>
  );
}

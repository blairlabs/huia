import { UserProfile, UserSecurity, WorkOsWidgets } from "@workos-inc/widgets";
import "./workos-widgets.css";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { useTheme } from "@/components/theme-provider";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth, usesWorkosEmulator } from "@/lib/auth";

// WorkOS Emulate does not serve the API behind the profile and security
// widgets, so a local sign-in shows who you are instead.
function EmulatedAccount() {
  const { user } = useAuth();
  if (!user) return null;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{name}</CardTitle>
        <CardDescription>
          {user.email}. Profile and security settings are managed by WorkOS and are not available
          with the local WorkOS emulator.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export function AccountSettings() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Account</Text>
        <Text variant="muted">Manage your profile and security settings.</Text>
      </Stack>
      {usesWorkosEmulator ? <EmulatedAccount /> : <AccountWidgets />}
    </Stack>
  );
}

function AccountWidgets() {
  const { getAccessToken } = useAuth();
  const { resolvedTheme } = useTheme();

  return (
    <WorkOsWidgets
      className="w-full"
      theme={{
        appearance: resolvedTheme,
        hasBackground: false,
        panelBackground: "solid",
        radius: "large",
      }}
    >
      <Stack gap={6}>
        <UserProfile authToken={() => getAccessToken()} />
        <UserSecurity authToken={() => getAccessToken()} />
      </Stack>
    </WorkOsWidgets>
  );
}

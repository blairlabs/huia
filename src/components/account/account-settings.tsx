import { UserProfile, UserSecurity, WorkOsWidgets } from "@workos-inc/widgets";
import { useEffect, useState } from "react";
import "./workos-widgets.css";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { useTheme } from "@/components/theme-provider";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth, usesWorkosEmulator } from "@/lib/auth";

function useResolvedAppearance(): "light" | "dark" {
  const { theme } = useTheme();
  const [systemAppearance, setSystemAppearance] = useState<"light" | "dark">("light");

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemAppearance(media.matches ? "dark" : "light");
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  if (theme === "light") return "light";
  if (theme === "dark") return "dark";
  return systemAppearance;
}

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
  const appearance = useResolvedAppearance();

  return (
    <WorkOsWidgets
      className="w-full"
      theme={{
        appearance,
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

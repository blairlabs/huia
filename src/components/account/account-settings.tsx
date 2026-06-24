import { UserProfile, UserSecurity, WorkOsWidgets } from "@workos-inc/widgets";
import { useMemo } from "react";
import "./workos-widgets.css";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { useTheme } from "@/components/theme-provider";
import { useAuth } from "@/lib/auth";

function useResolvedAppearance(): "light" | "dark" {
  const { theme } = useTheme();
  return useMemo(() => {
    if (theme === "light") return "light";
    if (theme === "dark") return "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }, [theme]);
}

export function AccountSettings() {
  const { getAccessToken } = useAuth();
  const appearance = useResolvedAppearance();

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Account</Text>
        <Text variant="muted">Manage your profile and security settings.</Text>
      </Stack>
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
    </Stack>
  );
}

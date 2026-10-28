import { createFileRoute } from "@tanstack/react-router";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileCard } from "@/components/account/profile-card";
import { ThemeSelector } from "@/components/settings/theme-selector";

export const Route = createFileRoute("/dashboard/settings/account")({
  component: AccountSettings,
});

function AccountSettings() {
  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">Account</Text>
        <Text variant="muted">Your profile and how Lectern looks to you.</Text>
      </Stack>
      <ProfileCard />
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <ThemeSelector />
        </CardContent>
      </Card>
    </Stack>
  );
}

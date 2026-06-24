import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { ThemeSelector } from "./theme-selector";

export function GeneralSettings() {
  return (
    <Stack gap={6}>
      <Text variant="title">General</Text>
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

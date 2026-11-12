import { SegmentedChoice } from "@/components/forms/segmented-choice";
import { Label } from "@/components/ui/label";
import { Stack } from "@/components/layout";
import { useTheme } from "@/components/theme-provider";

const themeOptions = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

export function ThemeSelector() {
  const { theme, setTheme } = useTheme();

  return (
    <Stack gap={2}>
      <Label id="theme-label">Theme</Label>
      <SegmentedChoice
        aria-labelledby="theme-label"
        options={themeOptions}
        value={theme}
        onValueChange={setTheme}
      />
    </Stack>
  );
}

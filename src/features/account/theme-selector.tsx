import { Fragment } from "react";
import { ToggleGroup, ToggleGroupItem, ToggleGroupSeparator } from "@/components/ui/toggle-group";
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
      <ToggleGroup
        aria-labelledby="theme-label"
        variant="outline"
        value={[theme]}
        onValueChange={(next) => {
          const option = themeOptions.find((candidate) => candidate.value === next[0]);

          if (option) setTheme(option.value);
        }}
      >
        {themeOptions.map((option, index) => (
          <Fragment key={option.value}>
            {index > 0 ? <ToggleGroupSeparator /> : null}
            <ToggleGroupItem value={option.value}>{option.label}</ToggleGroupItem>
          </Fragment>
        ))}
      </ToggleGroup>
    </Stack>
  );
}

import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import {
  HEX_COLOR,
  accentForeground,
  contrastRatio,
  deriveDarkAccent,
  oklchToHex,
} from "@/lib/color";

// Mirror the page backgrounds from src/styles.css so the previews and the
// contrast checks reflect what an org actually sees in each theme.
const LIGHT_BG = "#ffffff"; // --background (light)
const DARK_BG = oklchToHex({ l: 0.141, c: 0.005, h: 285.823 }); // --background (dark)
const DARK_CARD = oklchToHex({ l: 0.21, c: 0.006, h: 285.885 }); // --card (dark)

// Below this WCAG ratio a filled button struggles to stand out from the page
// (the 3:1 threshold for UI components / large text).
const MIN_UI_CONTRAST = 3;

function ModeCard({
  label,
  surface,
  buttonColor,
}: {
  label: string;
  surface: string;
  buttonColor: string;
}) {
  return (
    <Stack gap={2} className="flex-1">
      <Text variant="muted" className="text-xs">
        {label}
      </Text>
      <div
        className="flex items-center justify-center rounded-lg border p-4"
        style={{ backgroundColor: surface }}
      >
        <span
          className="inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium"
          style={{ backgroundColor: buttonColor, color: accentForeground(buttonColor) }}
        >
          Register
        </span>
      </div>
    </Stack>
  );
}

export function AccentPreview({ accent }: { accent: string }) {
  if (!HEX_COLOR.test(accent)) return null;

  const dark = deriveDarkAccent(accent);
  const warnings: string[] = [];

  if (contrastRatio(accent, LIGHT_BG) < MIN_UI_CONTRAST) {
    warnings.push("Light mode: this colour has low contrast against the white page.");
  }

  if (contrastRatio(dark, DARK_BG) < MIN_UI_CONTRAST) {
    warnings.push("Dark mode: this colour has low contrast against the dark page.");
  }

  return (
    <Stack gap={2}>
      <Row gap={3}>
        <ModeCard label="Light mode" surface={LIGHT_BG} buttonColor={accent} />
        <ModeCard label="Dark mode (auto-adjusted)" surface={DARK_CARD} buttonColor={dark} />
      </Row>
      {warnings.length > 0 ? (
        <Stack gap={1}>
          {warnings.map((warning) => (
            <Text key={warning} variant="muted" className="text-amber-600 dark:text-amber-500">
              {warning}
            </Text>
          ))}
        </Stack>
      ) : (
        <Text variant="muted" className="text-xs">
          Dark mode uses an auto-lightened version so the accent stays readable in both themes.
        </Text>
      )}
    </Stack>
  );
}

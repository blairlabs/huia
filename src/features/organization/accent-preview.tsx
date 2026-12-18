import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { oklchToHex } from "@/lib/color";
import { deriveDarkAccent } from "@/lib/org-accent";
import { accentForeground, contrastRatio, HEX_COLOR } from "@/shared/color";
import { THEME_DARK_CARD, THEME_LIGHT_BACKGROUND } from "@/features/organization/theme-colors";

const LIGHT_BG = oklchToHex(THEME_LIGHT_BACKGROUND);
const DARK_CARD = oklchToHex(THEME_DARK_CARD);

const MIN_UI_CONTRAST = 3;

function ModeCard({
  label,
  surface,
  buttonColor,
  buttonForeground,
}: {
  label: string;
  surface: string;
  buttonColor: string;
  buttonForeground: string;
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
          style={{ backgroundColor: buttonColor, color: buttonForeground }}
        >
          Register
        </span>
      </div>
    </Stack>
  );
}

/** Previews a hex accent colour on light and dark cards and warns when its light-mode contrast is below 3:1, returning null for an invalid colour. */
export function AccentPreview({ accent }: { accent: string }) {
  if (!HEX_COLOR.test(accent)) return null;

  const dark = deriveDarkAccent(accent);

  return (
    <Stack gap={2}>
      <Row gap={3}>
        <ModeCard
          label="Light mode"
          surface={LIGHT_BG}
          buttonColor={accent}
          buttonForeground={accentForeground(accent)}
        />
        <ModeCard
          label="Dark mode"
          surface={DARK_CARD}
          buttonColor={dark.color}
          buttonForeground={dark.foreground}
        />
      </Row>
      {contrastRatio(accent, LIGHT_BG) < MIN_UI_CONTRAST ? (
        <Text variant="muted" className="text-warning-foreground">
          Light mode: this colour has low contrast against the white page.
        </Text>
      ) : null}
    </Stack>
  );
}

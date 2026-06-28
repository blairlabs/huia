import { Image, Text, View } from "@react-pdf/renderer";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeLine,
  BadgeLinePosition,
  BadgeParticipant,
} from "./types";

const LINE_SIZE_PT: Record<BadgeLine["size"], number> = {
  xs: 7,
  sm: 8.5,
  md: 11,
  lg: 16,
  xl: 24,
};

// fallow-ignore-next-line complexity
function variableValue(key: string, participant: BadgeParticipant): string {
  if (key === "name") return participant.name;
  if (key === "email") return participant.email ?? "";
  return participant.answersByKey[key] ?? "";
}

// Without a participant (the live preview) the raw template text is rendered
// directly, so the design shows its variables rather than any attendee's data.
function resolveLine(template: string, participant: BadgeParticipant | undefined): string {
  if (!participant) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g, (_, key: string) =>
    variableValue(key, participant),
  );
}

function fitLineFontSize(text: string, baseSize: number, widthPt: number): number {
  const usableWidth = widthPt - 28;
  const estimated = usableWidth / (Math.max(text.length, 1) * 0.54);
  return Math.max(6, Math.min(baseSize, estimated));
}

function linesForPosition(lines: BadgeLine[], position: BadgeLinePosition) {
  return lines.filter((line) => line.position === position).sort((a, b) => a.order - b.order);
}

// fallow-ignore-next-line complexity
function LineRegion({
  lines,
  participant,
  fontFamily,
  widthPt,
  align = "center",
}: {
  lines: BadgeLine[];
  participant?: BadgeParticipant;
  fontFamily: string;
  widthPt: number;
  align?: "flex-start" | "center" | "flex-end";
}) {
  if (lines.length === 0) return <View />;

  return (
    <View
      key={lines.map((line) => `${line.id}:${line.order}`).join(",")}
      style={{ gap: 2, alignItems: align }}
    >
      {
        // fallow-ignore-next-line complexity
        lines.map((line) => {
          const value = resolveLine(line.template, participant);
          if (!value) return null;
          const baseSize = LINE_SIZE_PT[line.size];
          return (
            <Text
              key={`${line.id}:${line.order}`}
              style={{
                maxWidth: widthPt - 20,
                fontFamily,
                fontSize: fitLineFontSize(value, baseSize, widthPt),
                fontWeight: line.size === "lg" || line.size === "xl" ? 600 : 400,
                color: "#18181b",
                textAlign: align === "center" ? "center" : align === "flex-end" ? "right" : "left",
              }}
            >
              {value}
            </Text>
          );
        })
      }
    </View>
  );
}

// fallow-ignore-next-line complexity
export function Badge({
  participant,
  branding,
  config,
  widthPt,
  heightPt,
}: {
  participant?: BadgeParticipant;
  branding: BadgeBranding;
  config: BadgeConfig;
  widthPt: number;
  heightPt: number;
}) {
  const padding = Math.max(10, heightPt * 0.08);
  const logoHeight = Math.min(heightPt * 0.2, 34);
  const topLines = linesForPosition(config.lines, "top");
  const middleLines = linesForPosition(config.lines, "middle");
  const bottomLines = linesForPosition(config.lines, "bottom");

  return (
    <View
      style={{
        width: widthPt,
        height: heightPt,
        padding,
        fontFamily: config.fontFamily,
        color: "#18181b",
        backgroundColor: "#ffffff",
        borderWidth: config.cutGuides ? 0.5 : 0,
        borderColor: "#d4d4d8",
        borderStyle: "solid",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: 6,
      }}
    >
      {branding.accentColor ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: Math.max(4, heightPt * 0.04),
            backgroundColor: branding.accentColor,
          }}
        />
      ) : null}

      <View style={{ minHeight: logoHeight, gap: 4 }}>
        {config.showLogo && branding.logoUrl ? (
          <Image
            src={branding.logoUrl}
            style={{
              alignSelf: "flex-start",
              height: logoHeight,
              maxWidth: widthPt * 0.55,
              objectFit: "contain",
            }}
          />
        ) : null}
        <LineRegion
          lines={topLines}
          participant={participant}
          fontFamily={config.fontFamily}
          widthPt={widthPt}
          align="flex-start"
        />
      </View>

      <View style={{ flexGrow: 1, justifyContent: "center" }}>
        <LineRegion
          lines={middleLines}
          participant={participant}
          fontFamily={config.fontFamily}
          widthPt={widthPt}
        />
      </View>

      <View style={{ gap: 6 }}>
        <LineRegion
          lines={bottomLines}
          participant={participant}
          fontFamily={config.fontFamily}
          widthPt={widthPt}
          align="flex-end"
        />
        {branding.sponsorLogoUrls.length > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {branding.sponsorLogoUrls.map((url) => (
              <Image
                key={url}
                src={url}
                style={{ height: heightPt * 0.1, maxWidth: widthPt * 0.28, objectFit: "contain" }}
              />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

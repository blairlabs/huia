import { Image, Text, View } from "@react-pdf/renderer";
import {
  accentHeight,
  contentTopInset,
  edgeLinePlacement,
  fitLineFontSize,
  LINE_SIZE_PT,
  linesForPosition,
  measureLineStack,
  primaryLogoLayout,
  resolveBadgeLine,
  sponsorLogoLayout,
} from "@/components/dashboard/printables/badge-layout";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeLine,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";

// fallow-ignore-next-line complexity
function LineRegion({
  lines,
  participant,
  fontFamily,
  widthPt,
  maxWidthPt,
  align = "center",
}: {
  lines: BadgeLine[];
  participant?: BadgeParticipant;
  fontFamily: string;
  widthPt: number;
  maxWidthPt?: number;
  align?: "flex-start" | "center" | "flex-end";
}) {
  if (lines.length === 0) return <View />;

  const textWidth = Math.max(0, maxWidthPt ?? widthPt - 20);

  return (
    <View
      key={lines.map((line) => `${line.id}:${line.order}`).join(",")}
      style={{ gap: 2, alignItems: align }}
    >
      {
        // fallow-ignore-next-line complexity
        lines.map((line) => {
          const value = resolveBadgeLine(line.template, participant);
          if (!value) return null;
          const baseSize = LINE_SIZE_PT[line.size];
          return (
            <Text
              key={`${line.id}:${line.order}`}
              style={{
                maxWidth: textWidth,
                fontFamily,
                fontSize: fitLineFontSize(value, baseSize, textWidth + 28),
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
  const hasAccent = Boolean(branding.accentColor);
  const topInset = contentTopInset({ heightPt, padding, hasAccent });
  const hasPrimaryLogo = config.showLogo && Boolean(branding.logoUrl);
  const logo = primaryLogoLayout({ widthPt, heightPt, padding, hasLogo: hasPrimaryLogo });
  const topLines = linesForPosition(config.lines, "top");
  const middleLines = linesForPosition(config.lines, "middle");
  const bottomLines = linesForPosition(config.lines, "bottom");
  const topValues = topLines.map((line) => resolveBadgeLine(line.template, participant));
  const bottomValues = bottomLines.map((line) => resolveBadgeLine(line.template, participant));
  const topStack = measureLineStack({ lines: topLines, values: topValues, widthPt });
  const bottomStack = measureLineStack({ lines: bottomLines, values: bottomValues, widthPt });
  const logoObstacle = hasPrimaryLogo
    ? { x: padding, y: topInset, width: logo.width, height: logo.height }
    : null;
  const sponsors = sponsorLogoLayout({
    widthPt,
    heightPt,
    padding,
    count: branding.sponsorLogoUrls.length,
  });
  const topPlacement = edgeLinePlacement({
    edge: "top",
    widthPt,
    heightPt,
    padding,
    topInset,
    obstacle: logoObstacle,
    lineStackWidth: topStack.width,
    lineStackHeight: topStack.height,
  });
  const bottomPlacement = edgeLinePlacement({
    edge: "bottom",
    widthPt,
    heightPt,
    padding,
    topInset,
    obstacle: sponsors.rect,
    lineStackWidth: bottomStack.width,
    lineStackHeight: bottomStack.height,
  });

  return (
    <View
      style={{
        width: widthPt,
        height: heightPt,
        position: "relative",
        fontFamily: config.fontFamily,
        color: "#18181b",
        backgroundColor: "#ffffff",
        borderWidth: config.cutGuides ? 0.5 : 0,
        borderColor: "#d4d4d8",
        borderStyle: "solid",
      }}
    >
      {hasAccent ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: accentHeight(heightPt),
            backgroundColor: branding.accentColor,
          }}
        />
      ) : null}

      {hasPrimaryLogo ? (
        <Image
          src={branding.logoUrl!}
          style={{
            position: "absolute",
            left: padding,
            top: topInset,
            width: logo.width,
            height: logo.height,
            objectFit: "contain",
            objectPosition: "left center",
          }}
        />
      ) : null}

      {topLines.length > 0 ? (
        <View
          style={{
            position: "absolute",
            left: topPlacement.x,
            top: topPlacement.y,
            width: topPlacement.width,
          }}
        >
          <LineRegion
            lines={topLines}
            participant={participant}
            fontFamily={config.fontFamily}
            widthPt={widthPt}
            maxWidthPt={topPlacement.width}
            align={topPlacement.align}
          />
        </View>
      ) : null}

      <View
        style={{
          position: "absolute",
          left: padding,
          right: padding,
          top: topInset,
          bottom: padding,
          justifyContent: "center",
        }}
      >
        <LineRegion
          lines={middleLines}
          participant={participant}
          fontFamily={config.fontFamily}
          widthPt={widthPt}
        />
      </View>

      {bottomLines.length > 0 ? (
        <View
          style={{
            position: "absolute",
            left: bottomPlacement.x,
            top: bottomPlacement.y,
            width: bottomPlacement.width,
          }}
        >
          <LineRegion
            lines={bottomLines}
            participant={participant}
            fontFamily={config.fontFamily}
            widthPt={widthPt}
            maxWidthPt={bottomPlacement.width}
            align={bottomPlacement.align}
          />
        </View>
      ) : null}

      {sponsors.rect ? (
        <View
          style={{
            position: "absolute",
            left: sponsors.rect.x,
            top: sponsors.rect.y,
            width: sponsors.rect.width,
            height: sponsors.rect.height,
            flexDirection: "row",
            alignItems: "center",
            gap: sponsors.gap,
            flexWrap: "wrap",
          }}
        >
          {branding.sponsorLogoUrls.map((url) => (
            <Image
              key={url}
              src={url}
              style={{
                height: sponsors.logoHeight,
                maxWidth: sponsors.maxLogoWidth,
                objectFit: "contain",
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

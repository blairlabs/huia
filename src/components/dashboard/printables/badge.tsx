import { Image, Path, Svg, Text, View } from "@react-pdf/renderer";
import {
  contentTopInset,
  DEFAULT_LINE_TEXT_COLOR,
  edgeLinePlacement,
  fitLineFontSize,
  lineFontSizePt,
  linesForPosition,
  measureLineStack,
  primaryLogoLayout,
  resolveBadgeLine,
  sponsorLogoLayout,
} from "@/components/dashboard/printables/badge-layout";
import { exteriorCutGuidePath } from "@/components/dashboard/printables/cut-guides";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeLine,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";
import {
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  clampLogoSizeMm,
  mmToPt,
} from "@/components/dashboard/printables/types";

function LineRegion({
  lines,
  participant,
  fontFamily,
  widthPt,
  maxWidthPt,
  lineGapMm,
  align = "center",
}: {
  lines: BadgeLine[];
  participant?: BadgeParticipant;
  fontFamily: string;
  widthPt: number;
  maxWidthPt?: number;
  lineGapMm: number;
  align?: "flex-start" | "center" | "flex-end";
}) {
  if (lines.length === 0) return <View />;

  const textWidth = Math.max(0, maxWidthPt ?? widthPt - 20);

  return (
    <View
      key={lines.map((line) => `${line.id}:${line.order}`).join(",")}
      style={{ gap: mmToPt(lineGapMm), alignItems: align }}
    >
      {lines.map((line) => {
        const value = resolveBadgeLine(line.template, participant);
        if (!value) return null;
        return (
          <Text
            key={`${line.id}:${line.order}`}
            style={{
              maxWidth: textWidth,
              fontFamily,
              fontSize: fitLineFontSize(value, lineFontSizePt(line), textWidth + 28),
              fontWeight: line.fontWeight,
              color: line.textColor || DEFAULT_LINE_TEXT_COLOR,
              textAlign: align === "center" ? "center" : align === "flex-end" ? "right" : "left",
            }}
          >
            {value}
          </Text>
        );
      })}
    </View>
  );
}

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
  const padding = mmToPt(config.contentPaddingMm);
  const accentHeightPt = mmToPt(config.accentHeightMm);
  const cutGuideStrokeWidthPt = mmToPt(config.cutGuideStrokeWidthMm);
  const cutGuideBleedPt = config.cutGuides ? cutGuideStrokeWidthPt : 0;
  const seamOverlapPt = config.cutGuides ? Math.min(cutGuideStrokeWidthPt, 0.5) : 0;
  const cornerRadiusPt = mmToPt(config.cutGuideRadiusMm);
  const hasAccent = Boolean(branding.accentColor);
  const topInset = contentTopInset({ padding, accentHeightPt, hasAccent });
  const hasPrimaryLogo = config.showLogo && Boolean(branding.logoUrl);
  const logo = primaryLogoLayout({
    widthPt,
    padding,
    hasLogo: hasPrimaryLogo,
    logoHeightPt: mmToPt(clampLogoSizeMm(config.orgLogoHeightMm, ORG_LOGO_SIZE_MAX_MM)),
  });
  const topLines = linesForPosition(config.lines, "top");
  const middleLines = linesForPosition(config.lines, "middle");
  const bottomLines = linesForPosition(config.lines, "bottom");
  const topValues = topLines.map((line) => resolveBadgeLine(line.template, participant));
  const bottomValues = bottomLines.map((line) => resolveBadgeLine(line.template, participant));
  const topStack = measureLineStack({
    lines: topLines,
    values: topValues,
    widthPt,
    lineGapMm: config.lineGapMm,
  });
  const bottomStack = measureLineStack({
    lines: bottomLines,
    values: bottomValues,
    widthPt,
    lineGapMm: config.lineGapMm,
  });
  const logoObstacle = hasPrimaryLogo
    ? { x: padding, y: topInset, width: logo.width, height: logo.height }
    : null;
  const sponsors = sponsorLogoLayout({
    widthPt,
    heightPt,
    padding,
    count: branding.sponsorLogoUrls.length,
    logoHeightPt: mmToPt(clampLogoSizeMm(config.sponsorLogoHeightMm, SPONSOR_LOGO_SIZE_MAX_MM)),
    sponsorLogoGapMm: config.sponsorLogoGapMm,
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
    logoTextGapMm: config.orgLogoTextGapMm,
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
    logoTextGapMm: config.sponsorLogoTextGapMm,
  });

  return (
    <View
      style={{
        width: widthPt + cutGuideBleedPt * 2,
        height: heightPt + cutGuideBleedPt * 2,
        position: "relative",
        fontFamily: config.fontFamily,
        color: "#18181b",
      }}
    >
      <View
        style={{
          position: "absolute",
          top: cutGuideBleedPt - seamOverlapPt,
          left: cutGuideBleedPt - seamOverlapPt,
          width: widthPt + seamOverlapPt * 2,
          height: heightPt + seamOverlapPt * 2,
          overflow: "hidden",
          borderRadius: cornerRadiusPt + seamOverlapPt,
          backgroundColor: "#ffffff",
        }}
      >
        <View
          style={{
            position: "absolute",
            top: seamOverlapPt,
            left: seamOverlapPt,
            width: widthPt,
            height: heightPt,
          }}
        >
          {hasAccent ? (
            <View
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: accentHeightPt,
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
                lineGapMm={config.lineGapMm}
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
              lineGapMm={config.lineGapMm}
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
                lineGapMm={config.lineGapMm}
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
      </View>

      {config.cutGuides ? (
        <Svg
          viewBox={`0 0 ${widthPt + cutGuideBleedPt * 2} ${heightPt + cutGuideBleedPt * 2}`}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: widthPt + cutGuideBleedPt * 2,
            height: heightPt + cutGuideBleedPt * 2,
          }}
        >
          <Path
            d={exteriorCutGuidePath(widthPt, heightPt, cornerRadiusPt, cutGuideStrokeWidthPt)}
            transform={`translate(${cutGuideBleedPt} ${cutGuideBleedPt})`}
            fill="none"
            stroke={config.cutGuideColor}
            strokeWidth={cutGuideStrokeWidthPt}
          />
        </Svg>
      ) : null}
    </View>
  );
}

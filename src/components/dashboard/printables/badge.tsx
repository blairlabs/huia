import { Image, Path, Svg, Text, View } from "@react-pdf/renderer";
import {
  alignmentToFlex,
  computeBadgeLayout,
  DEFAULT_LINE_TEXT_COLOR,
  fitLineFontSize,
  lineFontSizePt,
  resolveBadgeLine,
} from "@/components/dashboard/printables/badge-layout";
import { exteriorCutGuidePath } from "@/components/dashboard/printables/cut-guides";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeLine,
  BadgeParticipant,
} from "@/components/dashboard/printables/types";
import { mmToPt } from "@/components/dashboard/printables/types";

function LineRegion({
  lines,
  participant,
  widthPt,
  maxWidthPt,
  lineGapMm,
  align = "center",
}: {
  lines: BadgeLine[];
  participant?: BadgeParticipant;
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
        const lineAlign = alignmentToFlex(line.horizontalAlignment);
        return (
          <Text
            key={`${line.id}:${line.order}`}
            style={{
              maxWidth: textWidth,
              alignSelf: lineAlign,
              fontFamily: line.fontFamily,
              fontSize: fitLineFontSize(value, lineFontSizePt(line), textWidth + 28),
              fontWeight: line.fontWeight,
              color: line.textColor || DEFAULT_LINE_TEXT_COLOR,
              textAlign:
                line.horizontalAlignment === "center"
                  ? "center"
                  : line.horizontalAlignment === "right"
                    ? "right"
                    : "left",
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
  const accentHeightPt = mmToPt(config.accentHeightMm);
  const cutGuideStrokeWidthPt = mmToPt(config.cutGuideStrokeWidthMm);
  const cutGuideBleedPt = config.cutGuides ? cutGuideStrokeWidthPt : 0;
  const seamOverlapPt = config.cutGuides ? Math.min(cutGuideStrokeWidthPt, 0.5) : 0;
  const cornerRadiusPt = mmToPt(config.cutGuideRadiusMm);
  const {
    padding,
    topInset,
    hasAccent,
    hasPrimaryLogo,
    logo,
    logoObstacle,
    topLines,
    middleLines,
    bottomLines,
    sponsors,
    topPlacement,
    bottomPlacement,
  } = computeBadgeLayout({ config, branding, widthPt, heightPt, participant });

  return (
    <View
      style={{
        width: widthPt + cutGuideBleedPt * 2,
        height: heightPt + cutGuideBleedPt * 2,
        position: "relative",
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
                left: logoObstacle?.x ?? padding,
                top: topInset,
                width: logo.width,
                height: logo.height,
                objectFit: "contain",
                objectPosition: `${config.orgLogoAlignment} center`,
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
                justifyContent: alignmentToFlex(config.sponsorLogoAlignment),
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

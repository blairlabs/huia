import { Image, Path, Svg, View } from "@react-pdf/renderer";
import {
  alignmentToFlex,
  computeBadgeLayout,
  DEFAULT_LINE_TEXT_COLOR,
  flagPlacement,
} from "@/features/printables/badge-layout";
import { flagUrl } from "@/shared/country";
import { LineRegionPdf } from "@/features/printables/pdf/line-region-pdf";
import { computeBadgeFramePt } from "@/features/printables/badge-frame";
import { exteriorCutGuidePath } from "@/features/printables/pdf/cut-guide-path";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";
import { mmToPt } from "@/features/printables/printable-types";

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

  const {
    cornerRadiusPt,
    cutGuideStrokeWidthPt,
    cutGuideBleedPt,
    seamOverlapPt,
    cellWidthPt,
    cellHeightPt,
  } = computeBadgeFramePt(config, widthPt, heightPt);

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

  const flag = flagPlacement({ config, participant, availableWidthPt: widthPt - padding * 2 });

  const logoUrl = branding.logoUrl;

  return (
    <View
      style={{
        width: cellWidthPt,
        height: cellHeightPt,
        position: "relative",
        color: DEFAULT_LINE_TEXT_COLOR,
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

          {hasPrimaryLogo && logoUrl ? (
            <Image
              src={logoUrl}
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
              <LineRegionPdf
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
            {flag?.code ? (
              <Image
                src={`${branding.assetOrigin ?? ""}${flagUrl(flag.code)}`}
                style={{
                  alignSelf: "center",
                  width: flag.widthPt,
                  height: flag.heightPt,
                  marginBottom: middleLines.length > 0 ? flag.gapPt : 0,
                }}
              />
            ) : null}
            <LineRegionPdf
              lines={middleLines}
              participant={participant}
              widthPt={widthPt - padding * 2}
              maxWidthPt={widthPt - padding * 2}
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
              <LineRegionPdf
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
              {branding.sponsorLogoUrls.slice(0, sponsors.visibleCount).map((url) => (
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

      {config.cutGuides.enabled ? (
        <Svg
          viewBox={`0 0 ${cellWidthPt} ${cellHeightPt}`}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: cellWidthPt,
            height: cellHeightPt,
          }}
        >
          <Path
            d={exteriorCutGuidePath(widthPt, heightPt, cornerRadiusPt, cutGuideStrokeWidthPt)}
            transform={`translate(${cutGuideBleedPt} ${cutGuideBleedPt})`}
            fill="none"
            stroke={config.cutGuides.color}
            strokeWidth={cutGuideStrokeWidthPt}
          />
        </Svg>
      ) : null}
    </View>
  );
}

import { useEffect, useId, useState } from "react";
import {
  alignmentToFlex,
  computeBadgeLayout,
  DEFAULT_LINE_TEXT_COLOR,
  fitLineFontSize,
  lineFontSizePt,
  resolveBadgeLine,
} from "@/components/dashboard/printables/badge-layout";
import {
  expandedSmoothRectPath,
  exteriorCutGuidePath,
  smoothRectPath,
} from "@/components/dashboard/printables/cut-guides";
import { BADGE_FONTS } from "@/components/dashboard/printables/badge-font-assets";
import {
  DEFAULT_BADGE_CONFIG,
  isBadgeSizeValid,
  mmToPt,
} from "@/components/dashboard/printables/types";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeLine,
} from "@/components/dashboard/printables/types";
import type { CSSProperties } from "react";

type BadgePreviewProps = {
  branding: BadgeBranding;
  config: BadgeConfig;
};

const FONT_FACE_CSS = BADGE_FONTS.flatMap((font) =>
  Object.entries(font.weights).map(
    ([fontWeight, src]) => `
@font-face {
  font-family: "${font.family}";
  src: url("${src}") format("woff");
  font-weight: ${fontWeight};
  font-style: normal;
  font-display: swap;
}`,
  ),
).join("\n");

function LineRegion({
  lines,
  widthPt,
  maxWidthPt,
  lineGapMm,
  align = "center",
}: {
  lines: BadgeLine[];
  widthPt: number;
  maxWidthPt?: number;
  lineGapMm: number;
  align?: "flex-start" | "center" | "flex-end";
}) {
  if (lines.length === 0) return <div />;

  const textWidth = Math.max(0, maxWidthPt ?? widthPt - 20);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: mmToPt(lineGapMm),
        alignItems: align,
      }}
    >
      {lines.map((line) => {
        const value = resolveBadgeLine(line.template, undefined);
        if (!value) return null;
        const lineAlign = alignmentToFlex(line.horizontalAlignment);
        return (
          <div
            key={`${line.id}:${line.order}`}
            style={{
              maxWidth: textWidth,
              alignSelf: lineAlign,
              fontFamily: line.fontFamily,
              fontSize: fitLineFontSize(value, lineFontSizePt(line), textWidth + 28),
              fontWeight: line.fontWeight,
              color: line.textColor || DEFAULT_LINE_TEXT_COLOR,
              lineHeight: 1.1,
              hyphens: "none",
              overflowWrap: "normal",
              wordBreak: "keep-all",
              textAlign: line.horizontalAlignment,
              whiteSpace: "pre-wrap",
            }}
          >
            {value}
          </div>
        );
      })}
    </div>
  );
}

function HtmlBadgePreview({
  branding,
  config,
  widthPt,
  heightPt,
}: BadgePreviewProps & {
  widthPt: number;
  heightPt: number;
}) {
  const accentHeightPt = mmToPt(config.accentHeightMm);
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
  } = computeBadgeLayout({ config, branding, widthPt, heightPt });

  const badgeStyle: CSSProperties = {
    position: "relative",
    boxSizing: "border-box",
    width: widthPt,
    height: heightPt,
    overflow: "hidden",
    color: "#18181b",
    backgroundColor: "#ffffff",
  };

  return (
    <div style={badgeStyle}>
      {hasAccent ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            left: 0,
            height: accentHeightPt,
            backgroundColor: branding.accentColor,
          }}
        />
      ) : null}

      {hasPrimaryLogo ? (
        <img
          src={branding.logoUrl!}
          alt=""
          draggable={false}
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
        <div
          style={{
            position: "absolute",
            left: topPlacement.x,
            top: topPlacement.y,
            width: topPlacement.width,
          }}
        >
          <LineRegion
            lines={topLines}
            widthPt={widthPt}
            maxWidthPt={topPlacement.width}
            lineGapMm={config.lineGapMm}
            align={topPlacement.align}
          />
        </div>
      ) : null}

      <div
        style={{
          position: "absolute",
          right: padding,
          bottom: padding,
          left: padding,
          top: topInset,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        <LineRegion lines={middleLines} widthPt={widthPt} lineGapMm={config.lineGapMm} />
      </div>

      {bottomLines.length > 0 ? (
        <div
          style={{
            position: "absolute",
            left: bottomPlacement.x,
            top: bottomPlacement.y,
            width: bottomPlacement.width,
          }}
        >
          <LineRegion
            lines={bottomLines}
            widthPt={widthPt}
            maxWidthPt={bottomPlacement.width}
            lineGapMm={config.lineGapMm}
            align={bottomPlacement.align}
          />
        </div>
      ) : null}

      {sponsors.rect ? (
        <div
          style={{
            position: "absolute",
            left: sponsors.rect.x,
            top: sponsors.rect.y,
            display: "flex",
            width: sponsors.rect.width,
            height: sponsors.rect.height,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: alignmentToFlex(config.sponsorLogoAlignment),
            gap: sponsors.gap,
          }}
        >
          {branding.sponsorLogoUrls.map((url) => (
            <img
              key={url}
              src={url}
              alt=""
              draggable={false}
              style={{
                height: sponsors.logoHeight,
                maxWidth: sponsors.maxLogoWidth,
                objectFit: "contain",
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function BadgePreview({ branding, config }: BadgePreviewProps) {
  const generatedId = useId();
  const [renderedConfig, setRenderedConfig] = useState(config);

  // Out-of-bounds dimensions can create absurd preview geometry, so freeze the
  // preview on the last valid size while the user types an invalid value.
  const valid = isBadgeSizeValid(config);

  useEffect(() => {
    if (valid) setRenderedConfig(config);
  }, [config, valid]);

  const widthPt = mmToPt(renderedConfig.badgeWidthMm);
  const heightPt = mmToPt(renderedConfig.badgeHeightMm);
  const cutGuideStrokeWidthPt = mmToPt(
    Number.isFinite(renderedConfig.cutGuideStrokeWidthMm)
      ? renderedConfig.cutGuideStrokeWidthMm
      : DEFAULT_BADGE_CONFIG.cutGuideStrokeWidthMm,
  );
  const clipId = `badge-preview-shape-${generatedId.replaceAll(":", "")}`;
  const cornerRadius = mmToPt(renderedConfig.cutGuideRadiusMm);
  const cutGuideBleedPt = renderedConfig.cutGuides ? cutGuideStrokeWidthPt : 0;
  const seamOverlapPt = renderedConfig.cutGuides ? Math.min(cutGuideStrokeWidthPt, 0.5) : 0;
  const cellWidthPt = widthPt + cutGuideBleedPt * 2;
  const cellHeightPt = heightPt + cutGuideBleedPt * 2;
  const cellAspectRatio = cellWidthPt / cellHeightPt;
  const clipPath =
    seamOverlapPt > 0
      ? expandedSmoothRectPath(widthPt, heightPt, cornerRadius, seamOverlapPt)
      : smoothRectPath(widthPt, heightPt, cornerRadius);
  const guidePath = exteriorCutGuidePath(widthPt, heightPt, cornerRadius, cutGuideStrokeWidthPt);

  return (
    <div className="flex justify-center">
      <style>{FONT_FACE_CSS}</style>
      <div className="w-full max-w-sm" style={{ aspectRatio: cellAspectRatio }}>
        <svg
          aria-label="Badge preview"
          role="img"
          viewBox={`0 0 ${cellWidthPt} ${cellHeightPt}`}
          className="block size-full select-none"
        >
          <defs>
            <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
              <path d={clipPath} transform={`translate(${cutGuideBleedPt} ${cutGuideBleedPt})`} />
            </clipPath>
          </defs>
          <foreignObject
            x={cutGuideBleedPt - seamOverlapPt}
            y={cutGuideBleedPt - seamOverlapPt}
            width={widthPt + seamOverlapPt * 2}
            height={heightPt + seamOverlapPt * 2}
            clipPath={`url(#${clipId})`}
          >
            <div
              style={{
                position: "relative",
                width: widthPt + seamOverlapPt * 2,
                height: heightPt + seamOverlapPt * 2,
                backgroundColor: "#ffffff",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: seamOverlapPt,
                  left: seamOverlapPt,
                }}
              >
                <HtmlBadgePreview
                  branding={branding}
                  config={renderedConfig}
                  widthPt={widthPt}
                  heightPt={heightPt}
                />
              </div>
            </div>
          </foreignObject>
          {renderedConfig.cutGuides ? (
            <path
              d={guidePath}
              transform={`translate(${cutGuideBleedPt} ${cutGuideBleedPt})`}
              fill="none"
              stroke={renderedConfig.cutGuideColor}
              strokeWidth={cutGuideStrokeWidthPt}
            />
          ) : null}
        </svg>
      </div>
    </div>
  );
}

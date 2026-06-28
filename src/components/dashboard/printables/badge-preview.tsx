import { useEffect, useId, useState } from "react";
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
import { BADGE_FONTS } from "@/components/dashboard/printables/badge-font-assets";
import { isBadgeSizeValid, mmToPt } from "@/components/dashboard/printables/types";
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

function smoothRectPath(width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height / 2);
  const c = r * 0.45;
  return [
    `M ${r} 0`,
    `L ${width - r} 0`,
    `C ${width - c} 0 ${width} ${c} ${width} ${r}`,
    `L ${width} ${height - r}`,
    `C ${width} ${height - c} ${width - c} ${height} ${width - r} ${height}`,
    `L ${r} ${height}`,
    `C ${c} ${height} 0 ${height - c} 0 ${height - r}`,
    `L 0 ${r}`,
    `C 0 ${c} ${c} 0 ${r} 0`,
    "Z",
  ].join(" ");
}

const FONT_FACE_CSS = BADGE_FONTS.map(
  (font) => `
@font-face {
  font-family: "${font.family}";
  src: url("${font.regular}") format("woff");
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: "${font.family}";
  src: url("${font.semibold}") format("woff");
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}`,
).join("\n");

function LineRegion({
  lines,
  fontFamily,
  widthPt,
  maxWidthPt,
  align = "center",
}: {
  lines: BadgeLine[];
  fontFamily: string;
  widthPt: number;
  maxWidthPt?: number;
  align?: "flex-start" | "center" | "flex-end";
}) {
  if (lines.length === 0) return <div />;

  const textAlign = align === "center" ? "center" : align === "flex-end" ? "right" : "left";
  const textWidth = Math.max(0, maxWidthPt ?? widthPt - 20);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        alignItems: align,
      }}
    >
      {
        // fallow-ignore-next-line complexity
        lines.map((line) => {
          const value = resolveBadgeLine(line.template, undefined);
          if (!value) return null;
          const baseSize = LINE_SIZE_PT[line.size];
          return (
            <div
              key={`${line.id}:${line.order}`}
              style={{
                maxWidth: textWidth,
                fontFamily,
                fontSize: fitLineFontSize(value, baseSize, textWidth + 28),
                fontWeight: line.size === "lg" || line.size === "xl" ? 600 : 400,
                color: "#18181b",
                lineHeight: 1.1,
                hyphens: "none",
                overflowWrap: "normal",
                wordBreak: "keep-all",
                textAlign,
                whiteSpace: "pre-wrap",
              }}
            >
              {value}
            </div>
          );
        })
      }
    </div>
  );
}

// fallow-ignore-next-line complexity
function HtmlBadgePreview({
  branding,
  config,
  widthPt,
  heightPt,
}: BadgePreviewProps & {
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
  const topValues = topLines.map((line) => resolveBadgeLine(line.template, undefined));
  const bottomValues = bottomLines.map((line) => resolveBadgeLine(line.template, undefined));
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

  const badgeStyle: CSSProperties = {
    position: "relative",
    boxSizing: "border-box",
    width: widthPt,
    height: heightPt,
    overflow: "hidden",
    fontFamily: config.fontFamily,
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
            height: accentHeight(heightPt),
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
            fontFamily={config.fontFamily}
            widthPt={widthPt}
            maxWidthPt={topPlacement.width}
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
        <LineRegion lines={middleLines} fontFamily={config.fontFamily} widthPt={widthPt} />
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
            fontFamily={config.fontFamily}
            widthPt={widthPt}
            maxWidthPt={bottomPlacement.width}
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
  const aspectRatio = renderedConfig.badgeWidthMm / renderedConfig.badgeHeightMm;
  const clipId = `badge-preview-shape-${generatedId.replaceAll(":", "")}`;
  const cornerRadius = Math.min(widthPt, heightPt) * 0.08;
  const clipPath = smoothRectPath(widthPt, heightPt, cornerRadius);

  return (
    <div className="flex justify-center">
      <style>{FONT_FACE_CSS}</style>
      <div className="w-full max-w-sm" style={{ aspectRatio }}>
        <svg
          aria-label="Badge preview"
          role="img"
          viewBox={`0 0 ${widthPt} ${heightPt}`}
          className="block size-full select-none"
        >
          <defs>
            <clipPath id={clipId}>
              <path d={clipPath} />
            </clipPath>
          </defs>
          <foreignObject width={widthPt} height={heightPt} clipPath={`url(#${clipId})`}>
            <div>
              <HtmlBadgePreview
                branding={branding}
                config={renderedConfig}
                widthPt={widthPt}
                heightPt={heightPt}
              />
            </div>
          </foreignObject>
        </svg>
      </div>
    </div>
  );
}

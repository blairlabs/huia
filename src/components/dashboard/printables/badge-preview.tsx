import { useEffect, useId, useState } from "react";
import { fitLineFontSize, LINE_SIZE_PT, linesForPosition, resolveBadgeLine } from "./badge-layout";
import { BADGE_FONTS } from "./badge-font-assets";
import { isBadgeSizeValid, mmToPt } from "./types";
import type { BadgeBranding, BadgeConfig, BadgeLine } from "./types";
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
  align = "center",
}: {
  lines: BadgeLine[];
  fontFamily: string;
  widthPt: number;
  align?: "flex-start" | "center" | "flex-end";
}) {
  if (lines.length === 0) return <div />;

  const textAlign = align === "center" ? "center" : align === "flex-end" ? "right" : "left";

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
                maxWidth: widthPt - 20,
                fontFamily,
                fontSize: fitLineFontSize(value, baseSize, widthPt),
                fontWeight: line.size === "lg" || line.size === "xl" ? 600 : 400,
                color: "#18181b",
                lineHeight: 1.1,
                overflowWrap: "break-word",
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
  const logoHeight = Math.min(heightPt * 0.2, 34);
  const topLines = linesForPosition(config.lines, "top");
  const middleLines = linesForPosition(config.lines, "middle");
  const bottomLines = linesForPosition(config.lines, "bottom");

  const badgeStyle: CSSProperties = {
    position: "relative",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    gap: 6,
    width: widthPt,
    height: heightPt,
    overflow: "hidden",
    padding,
    fontFamily: config.fontFamily,
    color: "#18181b",
    backgroundColor: "#ffffff",
  };

  return (
    <div style={badgeStyle}>
      {branding.accentColor ? (
        <div
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            left: 0,
            height: Math.max(4, heightPt * 0.04),
            backgroundColor: branding.accentColor,
          }}
        />
      ) : null}

      <div style={{ minHeight: logoHeight, display: "flex", flexDirection: "column", gap: 4 }}>
        {config.showLogo && branding.logoUrl ? (
          <img
            src={branding.logoUrl}
            alt=""
            draggable={false}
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
          fontFamily={config.fontFamily}
          widthPt={widthPt}
          align="flex-start"
        />
      </div>

      <div
        style={{ flexGrow: 1, display: "flex", flexDirection: "column", justifyContent: "center" }}
      >
        <LineRegion lines={middleLines} fontFamily={config.fontFamily} widthPt={widthPt} />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <LineRegion
          lines={bottomLines}
          fontFamily={config.fontFamily}
          widthPt={widthPt}
          align="flex-end"
        />
        {branding.sponsorLogoUrls.length > 0 ? (
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
            }}
          >
            {branding.sponsorLogoUrls.map((url) => (
              <img
                key={url}
                src={url}
                alt=""
                draggable={false}
                style={{
                  height: heightPt * 0.1,
                  maxWidth: widthPt * 0.28,
                  objectFit: "contain",
                }}
              />
            ))}
          </div>
        ) : null}
      </div>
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

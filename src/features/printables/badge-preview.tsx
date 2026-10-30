import { useMemo, useState, type HTMLAttributes, type CSSProperties } from "react";
import {
  alignmentToFlex,
  computeBadgeLayout,
  DEFAULT_LINE_TEXT_COLOR,
  flagPlacement,
  printableFaceConfig,
  type FlagPlacement,
} from "@/features/printables/badge-layout";
import { flagUrl } from "@/shared/country";
import { PRINTABLE_KIND_LABELS } from "@/shared/printable-kinds";
import { LineRegionHtml } from "@/features/printables/line-region-html";
import { computeBadgeFramePt } from "@/features/printables/badge-frame";
import { BADGE_FONT_FACE_CSS } from "@/features/printables/badge-font-css";
import { isBadgeSizeValid, mmToPt } from "@/features/printables/printable-types";
import type { BadgeBranding, BadgeConfig } from "@/features/printables/printable-types";

type BadgePreviewProps = {
  branding: BadgeBranding;
  config: BadgeConfig;
};

function FlagPreview({ flag, style }: { flag: FlagPlacement; style: CSSProperties }) {
  const size = { width: flag.widthPt, height: flag.heightPt, alignSelf: "center", ...style };

  if (flag.code) return <img src={flagUrl(flag.code)} alt="" draggable={false} style={size} />;

  return (
    <div
      style={{
        ...size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        border: "1px dashed #a1a1aa",
        borderRadius: 2,
        backgroundColor: "#f4f4f5",
        color: "#71717a",
        fontSize: Math.max(6, Math.min(flag.heightPt / 4, 14)),
      }}
    >
      Flag
    </div>
  );
}

function HtmlBadgePreview({
  branding,
  config,
  widthPt,
  heightPt,
  cornerRadiusPt,
}: BadgePreviewProps & {
  widthPt: number;
  heightPt: number;
  cornerRadiusPt: number;
}) {
  const accentHeightPt = mmToPt(config.accentHeightMm);

  const layout = useMemo(
    () => computeBadgeLayout({ config, branding, widthPt, heightPt }),
    [config, branding, widthPt, heightPt],
  );

  const logoUrl = branding.logoUrl;
  const flag = flagPlacement({ config, availableWidthPt: widthPt - layout.padding * 2 });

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
  } = layout;

  const badgeStyle: CSSProperties = {
    position: "relative",
    boxSizing: "border-box",
    width: widthPt,
    height: heightPt,
    overflow: "hidden",
    borderRadius: cornerRadiusPt,
    color: DEFAULT_LINE_TEXT_COLOR,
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

      {hasPrimaryLogo && logoUrl ? (
        <img
          src={logoUrl}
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
          <LineRegionHtml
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
        {flag ? (
          <FlagPreview
            flag={flag}
            style={{ marginBottom: middleLines.length > 0 ? flag.gapPt : 0 }}
          />
        ) : null}
        <LineRegionHtml
          lines={middleLines}
          widthPt={widthPt - padding * 2}
          maxWidthPt={widthPt - padding * 2}
          lineGapMm={config.lineGapMm}
        />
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
          <LineRegionHtml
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
          {branding.sponsorLogoUrls.slice(0, sponsors.visibleCount).map((url) => (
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

function pageGeometryOf(config: BadgePreviewProps["config"]) {
  return {
    paperSize: config.paperSize,
    sheetOrientation: config.sheetOrientation,
    sheetMarginMm: config.sheetMarginMm,
    badge: {
      widthMm: config.badge.widthMm,
      heightMm: config.badge.heightMm,
    },
  };
}

type PageGeometry = ReturnType<typeof pageGeometryOf>;

function sameGeometry(a: PageGeometry, b: PageGeometry): boolean {
  return (
    a.paperSize === b.paperSize &&
    a.sheetOrientation === b.sheetOrientation &&
    a.sheetMarginMm === b.sheetMarginMm &&
    a.badge.widthMm === b.badge.widthMm &&
    a.badge.heightMm === b.badge.heightMm
  );
}

export function BadgePreview({ branding, config }: BadgePreviewProps) {
  const [lastValidGeometry, setLastValidGeometry] = useState(() => pageGeometryOf(config));

  const valid = isBadgeSizeValid(config);
  const geometry = pageGeometryOf(config);

  if (valid && !sameGeometry(geometry, lastValidGeometry)) {
    setLastValidGeometry(geometry);
  }

  const renderedConfig = printableFaceConfig(
    valid
      ? config
      : {
          ...config,
          paperSize: lastValidGeometry.paperSize,
          sheetOrientation: lastValidGeometry.sheetOrientation,
          sheetMarginMm: lastValidGeometry.sheetMarginMm,
          badge: { ...config.badge, ...lastValidGeometry.badge },
        },
  );

  const widthPt = mmToPt(renderedConfig.badge.widthMm);
  const heightPt = mmToPt(renderedConfig.badge.heightMm);

  const {
    cornerRadiusPt: cornerRadius,
    cutGuideStrokeWidthPt,
    cutGuideBleedPt,
    cellWidthPt,
    cellHeightPt,
  } = computeBadgeFramePt(renderedConfig, widthPt, heightPt);

  const cellAspectRatio = cellWidthPt / cellHeightPt;

  return (
    <div className="flex justify-center">
      <div className="w-full max-w-sm" style={{ aspectRatio: cellAspectRatio }}>
        <svg
          aria-label={`${PRINTABLE_KIND_LABELS[config.kind]} preview`}
          // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- An inline SVG cannot be an img.
          role="img"
          viewBox={`0 0 ${cellWidthPt} ${cellHeightPt}`}
          className="block size-full select-none"
        >
          <foreignObject x={0} y={0} width={cellWidthPt} height={cellHeightPt}>
            <div
              {...({
                xmlns: "http://www.w3.org/1999/xhtml",
                style: {
                  position: "relative",
                  width: cellWidthPt,
                  height: cellHeightPt,
                  backgroundColor: "transparent",
                },
              } satisfies HTMLAttributes<HTMLDivElement> & { xmlns: string })}
            >
              <style>{BADGE_FONT_FACE_CSS}</style>
              <div
                style={{
                  position: "absolute",
                  top: cutGuideBleedPt,
                  left: cutGuideBleedPt,
                }}
              >
                <HtmlBadgePreview
                  branding={branding}
                  config={renderedConfig}
                  widthPt={widthPt}
                  heightPt={heightPt}
                  cornerRadiusPt={cornerRadius}
                />
              </div>
              {renderedConfig.cutGuides.enabled ? (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    boxSizing: "border-box",
                    pointerEvents: "none",
                    border: `${cutGuideStrokeWidthPt}px solid ${renderedConfig.cutGuides.color}`,
                    borderRadius: cornerRadius + cutGuideStrokeWidthPt,
                  }}
                />
              ) : null}
            </div>
          </foreignObject>
        </svg>
      </div>
    </div>
  );
}

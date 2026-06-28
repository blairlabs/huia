import { useEffect, useId, useState, type HTMLAttributes } from "react";
import {
  alignmentToFlex,
  computeBadgeLayout,
  DEFAULT_LINE_TEXT_COLOR,
} from "@/components/dashboard/printables/badge-layout";
import { LineRegionHtml } from "@/components/dashboard/printables/line-region-html";
import { computeBadgeFramePt } from "@/components/dashboard/printables/badge-frame";
import {
  expandedSmoothRectPath,
  smoothRectPath,
} from "@/components/dashboard/printables/badge-shape";
import { exteriorCutGuidePath } from "@/components/dashboard/printables/cut-guide-path";
import { buildBadgeFontFaceCss } from "@/components/dashboard/printables/badge-font-css";
import { isBadgeSizeValid, mmToPt } from "@/components/dashboard/printables/types";
import type { BadgeBranding, BadgeConfig } from "@/components/dashboard/printables/types";
import type { CSSProperties } from "react";

type BadgePreviewProps = {
  branding: BadgeBranding;
  config: BadgeConfig;
};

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

export function BadgePreview({ branding, config }: BadgePreviewProps) {
  const generatedId = useId();
  const [lastValidGeometry, setLastValidGeometry] = useState({
    paperSize: config.paperSize,
    sheetOrientation: config.sheetOrientation,
    sheetMarginMm: config.sheetMarginMm,
    badge: {
      widthMm: config.badge.widthMm,
      heightMm: config.badge.heightMm,
    },
  });

  // Out-of-bounds dimensions can create absurd preview geometry, so freeze the
  // preview on the last valid size while the user types an invalid value.
  const valid = isBadgeSizeValid(config);

  useEffect(() => {
    if (valid) {
      setLastValidGeometry({
        paperSize: config.paperSize,
        sheetOrientation: config.sheetOrientation,
        sheetMarginMm: config.sheetMarginMm,
        badge: {
          widthMm: config.badge.widthMm,
          heightMm: config.badge.heightMm,
        },
      });
    }
  }, [config, valid]);

  const renderedConfig = valid
    ? config
    : {
        ...config,
        paperSize: lastValidGeometry.paperSize,
        sheetOrientation: lastValidGeometry.sheetOrientation,
        sheetMarginMm: lastValidGeometry.sheetMarginMm,
        badge: { ...config.badge, ...lastValidGeometry.badge },
      };

  const widthPt = mmToPt(renderedConfig.badge.widthMm);
  const heightPt = mmToPt(renderedConfig.badge.heightMm);
  const {
    cornerRadiusPt: cornerRadius,
    cutGuideStrokeWidthPt,
    cutGuideBleedPt,
    seamOverlapPt,
    cellWidthPt,
    cellHeightPt,
  } = computeBadgeFramePt(renderedConfig, widthPt, heightPt);
  const clipId = `badge-preview-shape-${generatedId.replaceAll(":", "")}`;
  const cellAspectRatio = cellWidthPt / cellHeightPt;
  const clipPath =
    seamOverlapPt > 0
      ? expandedSmoothRectPath(widthPt, heightPt, cornerRadius, seamOverlapPt)
      : smoothRectPath(widthPt, heightPt, cornerRadius);
  const guidePath = exteriorCutGuidePath(widthPt, heightPt, cornerRadius, cutGuideStrokeWidthPt);

  return (
    <div className="flex justify-center">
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
              {...({
                xmlns: "http://www.w3.org/1999/xhtml",
                style: {
                  position: "relative",
                  width: widthPt + seamOverlapPt * 2,
                  height: heightPt + seamOverlapPt * 2,
                  backgroundColor: "#ffffff",
                },
              } as HTMLAttributes<HTMLDivElement> & { xmlns: string })}
            >
              <style>{buildBadgeFontFaceCss()}</style>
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
          {renderedConfig.cutGuides.enabled ? (
            <path
              d={guidePath}
              transform={`translate(${cutGuideBleedPt} ${cutGuideBleedPt})`}
              fill="none"
              stroke={renderedConfig.cutGuides.color}
              strokeWidth={cutGuideStrokeWidthPt}
            />
          ) : null}
        </svg>
      </div>
    </div>
  );
}

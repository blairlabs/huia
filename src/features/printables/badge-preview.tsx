import { useId, useMemo, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { computeBadgeLayout, type BadgeLayout } from "@/features/printables/badge-layout";
import {
  RING_COLOR_HEX,
  CUT_GUIDE_STROKE_PT,
  rectPath,
} from "@/features/printables/badge-cut-guides";
import { BADGE_FONT_FACE_CSS, badgeFontStack } from "@/features/printables/badge-font-css";
import { useMeasuredBadgeConfig } from "@/features/printables/use-badge-text-measurer";
import { isBadgeSizeValid } from "@/features/printables/printable-types";
import type {
  BadgeBranding,
  BadgeConfig,
  BadgeParticipant,
} from "@/features/printables/printable-types";

type BadgePreviewProps = {
  branding: BadgeBranding;
  config: BadgeConfig;
  participant: BadgeParticipant | undefined;
};

const PAPER_COLOR = "#ffffff";

function BadgeSvg({ layout }: { layout: BadgeLayout }) {
  const clipId = useId();
  const bleed = CUT_GUIDE_STROKE_PT / 2;

  const outline = rectPath({ x: 0, y: 0, width: layout.widthPt, height: layout.heightPt });

  return (
    <svg
      aria-label="Badge preview"
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- An inline SVG cannot be an img.
      role="img"
      viewBox={`${-bleed} ${-bleed} ${layout.widthPt + bleed * 2} ${layout.heightPt + bleed * 2}`}
      className="block h-auto w-full select-none"
    >
      <style>{BADGE_FONT_FACE_CSS}</style>
      <defs>
        <clipPath id={clipId}>
          <path d={outline} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path d={outline} fill={PAPER_COLOR} />
        {layout.accent ? <rect {...layout.accent.rect} fill={layout.accent.color} /> : null}
        {[layout.orgLogo, ...layout.sponsorLogos].map((image) =>
          image ? (
            <image key={image.key} href={image.src} {...image.rect} preserveAspectRatio="none" />
          ) : null,
        )}
        {layout.texts.map((text) => (
          <text
            key={text.key}
            x={text.centerX}
            y={text.baselineY}
            textAnchor="middle"
            fontFamily={badgeFontStack(text.fontFamily)}
            fontWeight={text.fontWeight}
            fontSize={text.fontSizePt}
            fill={text.color}
            style={{ whiteSpace: "pre" }}
          >
            {text.text}
          </text>
        ))}
      </g>
      <path d={outline} fill="none" stroke={RING_COLOR_HEX} strokeWidth={CUT_GUIDE_STROKE_PT} />
    </svg>
  );
}

function useLastValidConfig(config: BadgeConfig): BadgeConfig {
  const [lastValid, setLastValid] = useState(config);
  const valid = isBadgeSizeValid(config);

  if (valid && lastValid !== config) setLastValid(config);

  return useMemo(
    () =>
      valid
        ? config
        : {
            ...config,
            paperSize: lastValid.paperSize,
            badge: {
              ...config.badge,
              widthMm: lastValid.badge.widthMm,
              heightMm: lastValid.badge.heightMm,
            },
          },
    [valid, config, lastValid],
  );
}

export function BadgePreview({ branding, config, participant }: BadgePreviewProps) {
  const renderedConfig = useLastValidConfig(config);
  const measured = useMeasuredBadgeConfig(renderedConfig, participant);

  const layout = useMemo(
    () =>
      measured
        ? computeBadgeLayout({
            config: measured.config,
            branding,
            participant: measured.participant,
            measure: measured.measure,
          })
        : null,
    [measured, branding],
  );

  if (!layout) {
    return (
      <div className="flex justify-center py-8">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="flex justify-center">
      <div className="w-full max-w-sm">
        <BadgeSvg layout={layout} />
      </div>
    </div>
  );
}

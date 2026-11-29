import { useId, useMemo, useState, type ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { computeBadgeLayout, type BadgeLayout } from "@/features/badges/badge-layout";
import { rectPath } from "@/features/badges/badge-cut-guides";
import { BADGE_FONT_FACE_CSS, badgeFontStack } from "@/features/badges/badge-font-css";
import { useMeasuredBadgeConfig } from "@/features/badges/use-badge-text-measurer";
import { isBadgeSizeValid } from "@/features/badges/badge-types";
import type { BadgeBranding, BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";

type BadgePreviewProps = {
  branding: BadgeBranding;
  config: BadgeConfig;
  participant: BadgeParticipant | undefined;
};

const PAPER_COLOR = "#ffffff";

function BadgeSvg({ layout }: { layout: BadgeLayout }) {
  const clipId = useId();

  const outline = rectPath({ x: 0, y: 0, width: layout.widthPt, height: layout.heightPt });

  return (
    <svg
      aria-label="Badge preview"
      role="img"
      viewBox={`0 0 ${layout.widthPt} ${layout.heightPt}`}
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
    </svg>
  );
}

function BadgeFrame({ children }: { children: ReactNode }) {
  return (
    <div
      className="mx-auto w-full max-w-sm rounded-2xl border bg-muted p-(--badge-frame-gap) [--badge-frame-gap:--spacing(1)]"
      data-slot="badge-frame"
    >
      <div
        className="overflow-hidden rounded-[calc(var(--radius-2xl)-var(--badge-frame-gap)-1px)]"
        data-slot="badge-paper"
      >
        {children}
      </div>
    </div>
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
    <BadgeFrame>
      <BadgeSvg layout={layout} />
    </BadgeFrame>
  );
}

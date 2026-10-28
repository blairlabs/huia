import { DEFAULT_BADGE_CONFIG, mmToPt } from "@/components/dashboard/printables/types";
import type { BadgeConfig } from "@/components/dashboard/printables/types";

const SEAM_OVERLAP_MAX_PT = 0.5;

type BadgeFrameConfig = Pick<BadgeConfig, "badge" | "cutGuides">;

function cutGuideStrokeWidthMm(config: BadgeFrameConfig): number {
  return Number.isFinite(config.cutGuides.strokeWidthMm)
    ? config.cutGuides.strokeWidthMm
    : DEFAULT_BADGE_CONFIG.cutGuides.strokeWidthMm;
}

export function computeBadgeFramePt(config: BadgeFrameConfig, widthPt: number, heightPt: number) {
  const cutGuideStrokeWidthPt = mmToPt(cutGuideStrokeWidthMm(config));
  const cutGuideBleedPt = config.cutGuides.enabled ? cutGuideStrokeWidthPt : 0;

  const seamOverlapPt = config.cutGuides.enabled
    ? Math.min(cutGuideStrokeWidthPt, SEAM_OVERLAP_MAX_PT)
    : 0;

  const cornerRadiusPt = mmToPt(config.badge.cornerRadiusMm);

  return {
    cornerRadiusPt,
    cutGuideStrokeWidthPt,
    cutGuideBleedPt,
    seamOverlapPt,
    cellWidthPt: widthPt + cutGuideBleedPt * 2,
    cellHeightPt: heightPt + cutGuideBleedPt * 2,
  };
}

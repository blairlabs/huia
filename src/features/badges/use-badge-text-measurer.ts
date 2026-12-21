import { useEffect, useState } from "react";
import { Effect, Result } from "effect";
import { toast } from "@/lib/toast";
import { runClientEffect } from "@/lib/run-client-effect";
import { badgeTextRequests } from "@/features/badges/badge-layout";
import { loadBadgeTextMeasurer } from "@/features/badges/badge-text-metrics";
import type { BadgeTextMeasurer } from "@/features/badges/badge-text-metrics";
import type { BadgeConfig, BadgeParticipant } from "@/features/badges/badge-types";

const BADGE_FONTS_FAILED =
  "Could not load badge fonts. Save the template edits you want to keep, then reload the page.";

/** Config and participant paired with the measurer loaded for them. */
export type MeasuredBadgeConfig = {
  config: BadgeConfig;
  participant: BadgeParticipant | undefined;
  measure: BadgeTextMeasurer;
};

/**
 * Asynchronously load font metrics for a config and participant, returning
 * `null` until the first load completes, keeping the previous result while
 * reloading, ignoring stale loads, and showing an error toast if loading fails.
 */
export function useMeasuredBadgeConfig(
  config: BadgeConfig,
  participant: BadgeParticipant | undefined,
): MeasuredBadgeConfig | null {
  const [measured, setMeasured] = useState<MeasuredBadgeConfig | null>(null);

  useEffect(() => {
    let active = true;

    async function measure(source: BadgeConfig, sourceParticipant: BadgeParticipant | undefined) {
      try {
        const result = await runClientEffect(
          Effect.suspend(() =>
            loadBadgeTextMeasurer(badgeTextRequests(source, [sourceParticipant])),
          ),
        );

        if (!active) return;

        if (Result.isFailure(result)) return toast.error(BADGE_FONTS_FAILED);
        setMeasured({ config: source, participant: sourceParticipant, measure: result.success });
      } catch {
        if (active) toast.error(BADGE_FONTS_FAILED);
      }
    }

    void measure(config, participant);

    return () => {
      active = false;
    };
  }, [config, participant]);

  return measured;
}

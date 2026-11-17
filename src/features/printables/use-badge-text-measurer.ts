import { useEffect, useState } from "react";
import { toastError } from "@/lib/toast";
import { badgeTextRequests } from "@/features/printables/badge-layout";
import {
  loadBadgeTextMeasurer,
  type BadgeTextMeasurer,
} from "@/features/printables/badge-text-metrics";
import type { BadgeConfig, BadgeParticipant } from "@/features/printables/printable-types";

export type MeasuredBadgeConfig = {
  config: BadgeConfig;
  participant: BadgeParticipant | undefined;
  measure: BadgeTextMeasurer;
};

export function useMeasuredBadgeConfig(
  config: BadgeConfig,
  participant: BadgeParticipant | undefined,
): MeasuredBadgeConfig | null {
  const [measured, setMeasured] = useState<MeasuredBadgeConfig | null>(null);

  useEffect(() => {
    let active = true;

    async function measure(source: BadgeConfig, sourceParticipant: BadgeParticipant | undefined) {
      try {
        const measurer = await loadBadgeTextMeasurer(
          badgeTextRequests(source, [sourceParticipant]),
        );

        if (active)
          setMeasured({ config: source, participant: sourceParticipant, measure: measurer });
      } catch (err) {
        if (active) toastError(err, "Could not load badge fonts");
      }
    }

    void measure(config, participant);

    return () => {
      active = false;
    };
  }, [config, participant]);

  return measured;
}

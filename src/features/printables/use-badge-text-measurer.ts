import { useEffect, useState } from "react";
import { toastError } from "@/lib/toast";
import { badgeTextRequests } from "@/features/printables/badge-layout";
import {
  loadBadgeTextMeasurer,
  type BadgeTextMeasurer,
} from "@/features/printables/badge-text-metrics";
import type { BadgeConfig } from "@/features/printables/printable-types";

export type MeasuredBadgeConfig = {
  config: BadgeConfig;
  measure: BadgeTextMeasurer;
};

export function useMeasuredBadgeConfig(config: BadgeConfig): MeasuredBadgeConfig | null {
  const [measured, setMeasured] = useState<MeasuredBadgeConfig | null>(null);

  useEffect(() => {
    let active = true;

    async function measure(source: BadgeConfig) {
      try {
        const measurer = await loadBadgeTextMeasurer(badgeTextRequests(source, [undefined]));

        if (active) setMeasured({ config: source, measure: measurer });
      } catch (err) {
        if (active) toastError(err, "Could not load badge fonts");
      }
    }

    void measure(config);

    return () => {
      active = false;
    };
  }, [config]);

  return measured;
}

import { skipToken, useQueries } from "@tanstack/react-query";
import { rasterizeToPng } from "@/features/badges/rasterize-image";
import type { BadgeImage } from "@/features/badges/badge-types";

/**
 * Rasterized Organisation and Sponsor logos ready for badge rendering; the Organisation logo is null when absent, still loading, or failed.
 */
export type RasterizedLogos = {
  orgLogo: BadgeImage | null;
  sponsorLogos: BadgeImage[];
};

/**
 * Rasterizes the Organisation and Sponsor logo URLs in parallel, dropping logos that fail instead of rejecting.
 */
export async function rasterizeLogoSet(
  orgLogoUrl: string | null | undefined,
  sponsorLogoUrls: string[],
): Promise<RasterizedLogos> {
  const [orgLogoPng, sponsorLogoPngs] = await Promise.all([
    orgLogoUrl ? rasterizeToPng(orgLogoUrl).catch(() => null) : null,
    Promise.all(sponsorLogoUrls.map((url) => rasterizeToPng(url).catch(() => null))),
  ]);

  return {
    orgLogo: orgLogoPng,
    sponsorLogos: sponsorLogoPngs.filter((png) => png !== null),
  };
}

/**
 * Loads and caches rasterized Organisation and Sponsor logos for the badge preview, skipping absent URLs and retries.
 */
export function useRasterizedLogos(
  orgLogoUrl: string | null | undefined,
  sponsorLogoUrls: string[],
): RasterizedLogos {
  return useQueries({
    queries: [orgLogoUrl, ...sponsorLogoUrls].map((url) => ({
      queryKey: ["rasterized-logo", url ?? null],
      queryFn: url ? () => rasterizeToPng(url) : skipToken,
      staleTime: Infinity,
      retry: false,
      throwOnError: false,
    })),
    combine: (results) => ({
      orgLogo: results[0]?.data ?? null,
      sponsorLogos: results.slice(1).flatMap((result) => (result.data ? [result.data] : [])),
    }),
  });
}

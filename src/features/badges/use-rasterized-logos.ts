import { skipToken, useQueries } from "@tanstack/react-query";
import type { Query } from "@tanstack/react-query";
import { Result } from "effect";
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
 * Rasterizes the Organisation and Sponsor logo URLs in parallel, dropping logos with typed failures while letting unexpected defects reject.
 *
 * @returns The Organisation logo and Sponsor logos that rasterized successfully.
 */
export async function rasterizeLogoSet(
  orgLogoUrl: string | null | undefined,
  sponsorLogoUrls: string[],
): Promise<RasterizedLogos> {
  const [orgLogo, sponsorLogos] = await Promise.all([
    orgLogoUrl ? rasterizeToPng(orgLogoUrl).then(Result.getOrNull) : null,
    Promise.all(sponsorLogoUrls.map((url) => rasterizeToPng(url).then(Result.getOrNull))),
  ]);

  return {
    orgLogo,
    sponsorLogos: sponsorLogos.filter((png): png is BadgeImage => png !== null),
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
      staleTime: (query: Query<Awaited<ReturnType<typeof rasterizeToPng>>>) =>
        query.state.data && Result.isSuccess(query.state.data) ? Infinity : 0,
      retry: false,
      throwOnError: false,
    })),
    combine: (results) => ({
      orgLogo: results[0]?.data ? Result.getOrNull(results[0].data) : null,
      sponsorLogos: results.slice(1).flatMap((result) => {
        const image = result.data ? Result.getOrNull(result.data) : null;

        return image ? [image] : [];
      }),
    }),
  });
}

import { skipToken, useQueries } from "@tanstack/react-query";
import { rasterizeToPng } from "@/features/printables/rasterize-image";
import type { BadgeImage } from "@/features/printables/printable-types";

export type RasterizedLogos = {
  orgLogo: BadgeImage | null;
  sponsorLogos: BadgeImage[];
};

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

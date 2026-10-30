import { useEffect, useMemo, useState } from "react";
import { rasterizeToPng } from "@/features/printables/rasterize-image";

const NO_LOGOS: string[] = [];

export type RasterizedLogos = {
  orgLogoUrl: string | null;
  sponsorLogoUrls: string[];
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
    orgLogoUrl: orgLogoPng,
    sponsorLogoUrls: sponsorLogoPngs.filter((png) => png !== null),
  };
}

export function useRasterizedLogos(
  orgLogoUrl: string | null | undefined,
  sponsorLogoUrls: string[],
): RasterizedLogos {
  const sponsorKey = sponsorLogoUrls.join("\n");
  const [orgLogo, setOrgLogo] = useState<{ source: string; png: string | null } | null>(null);
  const [sponsorLogos, setSponsorLogos] = useState<{ source: string; pngs: string[] } | null>(null);

  useEffect(() => {
    if (!orgLogoUrl) return;
    let active = true;

    async function rasterize(source: string) {
      const logos = await rasterizeLogoSet(source, []);

      if (active) setOrgLogo({ source, png: logos.orgLogoUrl });
    }

    void rasterize(orgLogoUrl);

    return () => {
      active = false;
    };
  }, [orgLogoUrl]);

  useEffect(() => {
    if (!sponsorKey) return;
    let active = true;

    async function rasterizeAll(source: string) {
      const logos = await rasterizeLogoSet(undefined, source.split("\n"));

      if (active) setSponsorLogos({ source, pngs: logos.sponsorLogoUrls });
    }

    void rasterizeAll(sponsorKey);

    return () => {
      active = false;
    };
  }, [sponsorKey]);

  const orgLogoPng = orgLogoUrl && orgLogo?.source === orgLogoUrl ? orgLogo.png : null;

  const sponsorLogoPngs =
    sponsorKey && sponsorLogos?.source === sponsorKey ? sponsorLogos.pngs : NO_LOGOS;

  return useMemo(
    () => ({ orgLogoUrl: orgLogoPng, sponsorLogoUrls: sponsorLogoPngs }),
    [orgLogoPng, sponsorLogoPngs],
  );
}

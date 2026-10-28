import { useEffect, useMemo, useState } from "react";
import { rasterizeToPng } from "@/lib/rasterize-image";

const NO_LOGOS: string[] = [];

// Convert org/sponsor logo URLs (which may be WebP) into PNG data URLs the PDF
// renderer can embed. Logos are omitted until their conversion resolves so the
// renderer never sees an unsupported source and logs "Not valid image extension".
//
// Each result remembers the source it came from, so a result for an earlier URL
// is ignored instead of being cleared by an effect.
export function useRasterizedLogos(
  orgLogoUrl: string | null | undefined,
  sponsorLogoUrls: string[],
): { orgLogoUrl: string | null; sponsorLogoUrls: string[] } {
  const sponsorKey = sponsorLogoUrls.join("\n");
  const [orgLogo, setOrgLogo] = useState<{ source: string; png: string | null } | null>(null);
  const [sponsorLogos, setSponsorLogos] = useState<{ source: string; pngs: string[] } | null>(null);

  useEffect(() => {
    if (!orgLogoUrl) return;
    let active = true;

    async function rasterize(source: string) {
      const png = await rasterizeToPng(source).catch(() => null);

      if (active) setOrgLogo({ source, png });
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
      const pngs = await Promise.all(
        source.split("\n").map((url) => rasterizeToPng(url).catch(() => null)),
      );

      if (active) setSponsorLogos({ source, pngs: pngs.filter((png) => png !== null) });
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

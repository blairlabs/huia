import { useEffect, useMemo, useState } from "react";
import { rasterizeToPng } from "@/lib/rasterize-image";

// Convert org/sponsor logo URLs (which may be WebP) into PNG data URLs the PDF
// renderer can embed. Logos are omitted until their conversion resolves so the
// renderer never sees an unsupported source and logs "Not valid image extension".
export function useRasterizedLogos(
  orgLogoUrl: string | null | undefined,
  sponsorLogoUrls: string[],
): { orgLogoUrl: string | null; sponsorLogoUrls: string[] } {
  const sponsorKey = sponsorLogoUrls.join("\n");
  const [orgLogoPng, setOrgLogoPng] = useState<string | null>(null);
  const [sponsorLogoPngs, setSponsorLogoPngs] = useState<string[]>([]);

  useEffect(() => {
    if (!orgLogoUrl) {
      setOrgLogoPng(null);
      return;
    }
    setOrgLogoPng(null);
    let active = true;
    rasterizeToPng(orgLogoUrl)
      .then((png) => {
        if (active) setOrgLogoPng(png);
      })
      .catch(() => {
        if (active) setOrgLogoPng(null);
      });
    return () => {
      active = false;
    };
  }, [orgLogoUrl]);

  useEffect(() => {
    const urls = sponsorKey ? sponsorKey.split("\n") : [];
    if (urls.length === 0) {
      setSponsorLogoPngs([]);
      return;
    }
    setSponsorLogoPngs([]);
    let active = true;
    Promise.all(urls.map((url) => rasterizeToPng(url).catch(() => null))).then((pngs) => {
      if (active) setSponsorLogoPngs(pngs.filter((png): png is string => png !== null));
    });
    return () => {
      active = false;
    };
  }, [sponsorKey]);

  return useMemo(
    () => ({ orgLogoUrl: orgLogoPng, sponsorLogoUrls: sponsorLogoPngs }),
    [orgLogoPng, sponsorLogoPngs],
  );
}
